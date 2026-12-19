import { randomInt, timingSafeEqual } from "node:crypto";
import { Injectable, Logger, type OnModuleInit, UnauthorizedException } from "@nestjs/common";
import {
  type AdminLoginRequest,
  type AdminLoginResponse,
  type AdminVerifyResponse,
  type ApiError,
} from "@rastreio/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { ThrottleScope } from "../auth/auth.constants.js";
import { getDummyHash, verifyPassword } from "../auth/password.js";
import { refundOnCapacity } from "../auth/refund-on-capacity.js";
import { hashSessionToken } from "../auth/session-token.js";
import { ThrottleService } from "../auth/throttle.service.js";
import type { ThrottleSubject } from "../auth/throttle-key.js";
import { TooManyAttemptsException } from "../common/http-errors.js";
import { DatabaseService } from "../db/database.service.js";
import { adminLoginCodes, admins } from "../db/schema.js";
import { Mailer } from "../mail/mailer.js";
import { sendInBackground } from "../mail/send-in-background.js";
import { ADMIN_CODE_MAX_ATTEMPTS, ADMIN_CODE_TTL_MINUTES } from "./admin.constants.js";
import { AdminActionsService } from "./admin-actions.service.js";
import { adminLoginCodeMail } from "./admin-login.mail.js";
import { AdminSessionService } from "./admin-session.service.js";

const LOGIN_SCOPES = [
  "admin_login_ip",
  "admin_login_email",
] as const satisfies readonly ThrottleScope[];
const VERIFY_SCOPES = ["admin_verify_ip"] as const satisfies readonly ThrottleScope[];

function invalidCredentials(): UnauthorizedException {
  const body: ApiError = { code: "invalid_credentials" };
  return new UnauthorizedException(body);
}

function generateCode(): string {
  return String(randomInt(100000, 1000000));
}

function sameHash(leftHex: string, rightHex: string): boolean {
  const left = Buffer.from(leftHex, "hex");
  const right = Buffer.from(rightHex, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Support panel sign-in (part 12): password first, then a 6-digit code emailed only when the
 * password is right and the admin is active. Unknown email, wrong password and disabled admin all
 * answer the same `200 { challengeId }`, run the same argon2 work and store a challenge with
 * `admin_id = null`, so the response reveals which admins exist only to someone with the password.
 */
@Injectable()
export class AdminAuthService implements OnModuleInit {
  private readonly logger = new Logger(AdminAuthService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly sessions: AdminSessionService,
    private readonly throttle: ThrottleService,
    private readonly mailer: Mailer,
    private readonly actions: AdminActionsService,
  ) {}

  /** Computes the dummy hash at boot, shared with the user login (auth/password.ts). */
  async onModuleInit(): Promise<void> {
    await getDummyHash();
  }

  async login(input: AdminLoginRequest, ip: string): Promise<AdminLoginResponse> {
    const subject: ThrottleSubject = { email: input.email, ip };
    await this.throttle.hitAll(LOGIN_SCOPES, subject);

    const { admin, valid } = await refundOnCapacity(
      this.throttle,
      LOGIN_SCOPES,
      subject,
      async () => {
        const [found] = await this.database.db
          .select()
          .from(admins)
          .where(eq(admins.email, input.email))
          .limit(1);
        const matches = await verifyPassword(
          input.password,
          found?.passwordHash ?? (await getDummyHash()),
        );
        return { admin: found, valid: matches };
      },
    );

    const passwordAdmin = admin && valid && admin.disabledAt === null ? admin : undefined;
    // After too many failed codes in 24 h, new challenges for this admin are disabled: the
    // response stays the same 200 { challengeId } with admin_id null and no e-mail is sent.
    const active =
      passwordAdmin !== undefined &&
      !(await this.throttle.isBlocked("admin_verify_admin", { email: passwordAdmin.id, ip }))
        ? passwordAdmin
        : undefined;
    const code = active ? generateCode() : undefined;
    // Always a real challenge row (and a hash of a 6-digit code), so shape and timing match.
    const codeHash = hashSessionToken(code ?? generateCode());
    const ttl = sql`make_interval(mins => ${ADMIN_CODE_TTL_MINUTES})`;
    const [challenge] = await this.database.db
      .insert(adminLoginCodes)
      .values({
        adminId: active?.id ?? null,
        codeHash,
        expiresAt: sql`now() + ${ttl}`,
      })
      .returning({ id: adminLoginCodes.id });
    if (!challenge) throw new Error("insert returned no row");

    if (active && code !== undefined) {
      sendInBackground(
        this.mailer,
        adminLoginCodeMail(active.email, code),
        this.logger,
        "admin login code mail failed",
      );
    }
    return { challengeId: challenge.id };
  }

  /**
   * Consumes the challenge and creates the admin session. Unknown, expired, used, disabled-admin
   * or over-limit challenges answer `401 invalid_credentials`; each attempt increments `attempts`
   * (up to 5) before the constant-time hash comparison. The code is single use.
   *
   * Known-admin challenges also count against the per-admin daily ceiling (`admin_verify_admin`,
   * keyed by admin id): 20 failed codes in 24 h, across challenges. When the ceiling is hit the
   * same `429 too_many_attempts` as the IP throttle is returned, a warning is logged and new
   * challenges for that admin are disabled until the window ends. Successful verification gives
   * the attempt back. Failed verifications of known admins are recorded as `login_failed` with no
   * code or e-mail; successful ones as `login`.
   */
  async verify(challengeId: string, code: string, ip: string): Promise<AdminVerifyResponse> {
    await this.throttle.hitAll(VERIFY_SCOPES, { email: "", ip });

    const [challenge] = await this.database.db
      .update(adminLoginCodes)
      .set({ attempts: sql`${adminLoginCodes.attempts} + 1` })
      .where(
        and(
          eq(adminLoginCodes.id, challengeId),
          isNull(adminLoginCodes.usedAt),
          sql`${adminLoginCodes.expiresAt} > now()`,
          sql`${adminLoginCodes.attempts} < ${ADMIN_CODE_MAX_ATTEMPTS}`,
        ),
      )
      .returning({
        id: adminLoginCodes.id,
        adminId: adminLoginCodes.adminId,
        codeHash: adminLoginCodes.codeHash,
      });
    if (!challenge) throw invalidCredentials();

    const matches = sameHash(hashSessionToken(code), challenge.codeHash);
    if (challenge.adminId === null) throw invalidCredentials();
    const adminId = challenge.adminId;
    const subject: ThrottleSubject = { email: adminId, ip };
    try {
      await this.throttle.hit("admin_verify_admin", subject);
    } catch (error: unknown) {
      if (error instanceof TooManyAttemptsException) {
        this.logger.warn(
          "admin code verification ceiling reached; new challenges disabled for 24 h",
        );
      }
      await this.recordLoginFailed(adminId, ip);
      throw error;
    }
    if (!matches) {
      await this.recordLoginFailed(adminId, ip);
      throw invalidCredentials();
    }

    const created = await this.database.db.transaction(async (tx) => {
      const [used] = await tx
        .update(adminLoginCodes)
        .set({ usedAt: sql`now()` })
        .where(
          and(
            eq(adminLoginCodes.id, challenge.id),
            isNull(adminLoginCodes.usedAt),
            sql`${adminLoginCodes.expiresAt} > now()`,
          ),
        )
        .returning({ adminId: adminLoginCodes.adminId });
      if (!used?.adminId) return null;
      const [admin] = await tx
        .select({ id: admins.id, email: admins.email, role: admins.role })
        .from(admins)
        .where(and(eq(admins.id, used.adminId), isNull(admins.disabledAt)))
        .limit(1);
      if (!admin) return null;
      const token = await this.sessions.create(tx, admin.id, ip);
      await this.actions.record(tx, {
        adminId: admin.id,
        ip,
        action: "login",
        targetType: null,
        targetId: null,
        reason: null,
        before: null,
        after: null,
      });
      return { token, admin: { email: admin.email, role: admin.role } };
    });
    if (!created) {
      await this.recordLoginFailed(adminId, ip);
      throw invalidCredentials();
    }
    await this.throttle.refund("admin_verify_admin", subject);
    return created;
  }

  /** Records a failed verification of a known admin; never the code, e-mail or other secrets. */
  private async recordLoginFailed(adminId: string, ip: string): Promise<void> {
    await this.actions.record(this.database.db, {
      adminId,
      ip,
      action: "login_failed",
      targetType: null,
      targetId: null,
      reason: null,
      before: null,
      after: null,
    });
  }
}
