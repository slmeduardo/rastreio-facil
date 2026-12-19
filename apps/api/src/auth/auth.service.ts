import {
  ConflictException,
  ForbiddenException,
  Injectable,
  type OnModuleInit,
  UnauthorizedException,
} from "@nestjs/common";
import {
  type ApiError,
  type AuthResponse,
  type AuthUser,
  CURRENT_TERMS_VERSION,
  type LoginRequest,
  type MeResponse,
  type SignupRequest,
  type UpdateNameRequest,
  type UpdateNotificationPreferenceRequest,
} from "@rastreio/shared";
import { and, eq, isNull } from "drizzle-orm";
import { isUniqueViolation } from "../common/db-errors.js";
import { DatabaseService } from "../db/database.service.js";
import { termsAcceptances, users } from "../db/schema.js";
import { type ThrottleScope, USERS_EMAIL_UNIQUE } from "./auth.constants.js";
import { toAuthUser } from "./auth-user.js";
import { DeviceService } from "./device.service.js";
import type { DeviceInfo } from "./device-info.js";
import { getDummyHash, hashPassword, verifyPassword } from "./password.js";
import { refundOnCapacity } from "./refund-on-capacity.js";
import { SessionService } from "./session.service.js";
import { ThrottleService } from "./throttle.service.js";
import type { ThrottleSubject } from "./throttle-key.js";

/** Login order of the attempt limits (rule 11). */
const LOGIN_SCOPES = [
  "login_ip",
  "login_email_ip",
  "login_email",
] as const satisfies readonly ThrottleScope[];

function conflict(body: ApiError): ConflictException {
  return new ConflictException(body);
}

function invalidCredentials(): UnauthorizedException {
  const body: ApiError = { code: "invalid_credentials" };
  return new UnauthorizedException(body);
}

function accountBanned(): ForbiddenException {
  const body: ApiError = { code: "account_banned" };
  return new ForbiddenException(body);
}

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    private readonly database: DatabaseService,
    private readonly sessions: SessionService,
    private readonly throttle: ThrottleService,
    private readonly devices: DeviceService,
  ) {}

  /** Computes the dummy hash at boot, so the first login with an unknown email is not slower. */
  async onModuleInit(): Promise<void> {
    await getDummyHash();
  }

  /**
   * Creates the account, records the acceptance of the current terms (section 13) and logs in.
   * A repeated email is caught by the unique index, which also covers two simultaneous signups.
   * Every signup counts towards `signup_ip`, including the ones that end in 409.
   */
  async signup(
    input: SignupRequest,
    ip: string,
    device: DeviceInfo | null = null,
  ): Promise<AuthResponse> {
    const subject: ThrottleSubject = { email: input.email, ip };
    await this.throttle.hit("signup_ip", subject);
    // Before the hash, so an outdated app is turned away cheaply.
    if (input.acceptedTermsVersion !== CURRENT_TERMS_VERSION) {
      throw conflict({ code: "terms_outdated" });
    }
    // Before the insert and independent of the email: a banned installation gets 403 even when the
    // email is already taken, so the answer never reveals which emails exist (part 17).
    if (
      device !== null &&
      (await this.devices.isInstallationBanned(this.database.db, device.installationId))
    ) {
      throw accountBanned();
    }
    const passwordHash = await refundOnCapacity(this.throttle, ["signup_ip"], subject, () =>
      hashPassword(input.password),
    );

    let response: AuthResponse;
    try {
      response = await this.database.db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({ name: input.name, email: input.email, passwordHash, role: input.role })
          .returning();
        if (!user) throw new Error("insert returned no row");
        await tx
          .insert(termsAcceptances)
          .values({ userId: user.id, termsVersion: input.acceptedTermsVersion });
        const token = await this.sessions.create(tx, user.id);
        return { token, user: toAuthUser(user) };
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error, USERS_EMAIL_UNIQUE)) {
        throw conflict({ code: "email_taken" });
      }
      throw error;
    }
    await this.devices.recordBestEffort(response.user.id, device);
    return response;
  }

  /**
   * A banned account answers `403 account_banned` only after the password matches: a wrong password
   * (and an unknown or deleted email) stays `401 invalid_credentials`, so the response never reveals
   * which emails exist to someone without the password. The session guard refuses its old sessions.
   *
   * Same answer for an unknown email and a wrong password, after the same amount of work.
   * Attempt limits first (rule 11), in this order, each one stopping the next: `login_ip` (only
   * failures count), `login_email_ip` (brute force from one IP) and `login_email` (distributed
   * ceiling). A blocked attempt never computes a hash, and gives back the scopes taken before the one
   * that blocked it (so insisting on one locked email does not lock the whole IP). A success refunds
   * `login_ip` and clears both email scopes; a wrong password gives nothing back.
   *
   * Race with a password change (decision 13 of plan 0005): the hash checked here may stop being the
   * current one while `verifyPassword` runs. The session is created only if the row still has that
   * hash, in a short transaction with `FOR SHARE`, which conflicts with the UPDATE of the change: if
   * the login locks first, the change waits and then deletes this session; if the change locks
   * first, the login re-reads the row and finds no match. No match → `401`, counted as a failure.
   * A deleted account (plan 0008) is never found: its email falls into the dummy hash, and a deletion
   * that commits during the hash leaves no row with that hash and `deleted_at IS NULL`.
   */
  async login(
    input: LoginRequest,
    ip: string,
    device: DeviceInfo | null = null,
  ): Promise<AuthResponse> {
    const subject: ThrottleSubject = { email: input.email, ip };
    await this.throttle.hitAll(LOGIN_SCOPES, subject);

    const { user, valid } = await refundOnCapacity(
      this.throttle,
      LOGIN_SCOPES,
      subject,
      async () => {
        const [found] = await this.database.db
          .select()
          .from(users)
          .where(and(eq(users.email, input.email), isNull(users.deletedAt)))
          .limit(1);
        const matches = await verifyPassword(
          input.password,
          found?.passwordHash ?? (await getDummyHash()),
        );
        return { user: found, valid: matches };
      },
    );
    if (!user || !valid) throw invalidCredentials();
    if (user.bannedAt !== null) throw accountBanned();

    const created = await this.database.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: users.id, bannedAt: users.bannedAt })
        .from(users)
        .where(
          and(
            eq(users.id, user.id),
            eq(users.passwordHash, user.passwordHash),
            isNull(users.deletedAt),
          ),
        )
        .for("share");
      if (!current) return { kind: "invalid" as const };
      if (current.bannedAt !== null) return { kind: "banned" as const };
      // Same shape as a banned account: only a valid password reaches this check, so a wrong
      // password or unknown email stays 401 (no email enumeration from a banned installation).
      if (device !== null && (await this.devices.isInstallationBanned(tx, device.installationId))) {
        return { kind: "banned" as const };
      }
      return { kind: "ok" as const, token: await this.sessions.create(tx, user.id) };
    });
    if (created.kind === "invalid") throw invalidCredentials();
    if (created.kind === "banned") throw accountBanned();
    const token = created.token;
    await this.devices.recordBestEffort(user.id, device);

    await this.throttle.refund("login_ip", subject);
    await this.throttle.clear("login_email_ip", subject);
    await this.throttle.clear("login_email", subject);
    return { token, user: toAuthUser(user) };
  }

  /**
   * `PATCH /auth/me` (ADR 0056): changes the name of the session's account only. The name is
   * already trimmed by `nameSchema`; it is never logged.
   */
  async updateName(userId: string, input: UpdateNameRequest): Promise<MeResponse> {
    const [user] = await this.database.db
      .update(users)
      .set({ name: input.name })
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        emailVerifiedAt: users.emailVerifiedAt,
        notifyByEmail: users.notifyByEmail,
      });
    if (!user) {
      const body: ApiError = { code: "unauthorized" };
      throw new UnauthorizedException(body);
    }
    return { user: toAuthUser(user) };
  }

  /**
   * `PATCH /auth/account/notifications` (part 08): turns load event e-mail notifications on or off
   * for the session's account only. Security e-mails ignore this preference.
   */
  async updateNotifications(
    userId: string,
    input: UpdateNotificationPreferenceRequest,
  ): Promise<AuthUser> {
    const [user] = await this.database.db
      .update(users)
      .set({ notifyByEmail: input.notifyByEmail })
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        emailVerifiedAt: users.emailVerifiedAt,
        notifyByEmail: users.notifyByEmail,
      });
    if (!user) {
      const body: ApiError = { code: "unauthorized" };
      throw new UnauthorizedException(body);
    }
    return toAuthUser(user);
  }
}
