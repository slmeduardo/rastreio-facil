import { BadRequestException, ForbiddenException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  type ApiError,
  type AuthResponse,
  type PasswordResetConfirm,
  type PasswordResetRequest,
  RESET_PASSWORD_PATH,
} from "@rastreio/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import { describeError } from "../common/safe-exception.filter.js";
import type { Env } from "../config/env.js";
import { DatabaseService } from "../db/database.service.js";
import { sessions, users } from "../db/schema.js";
import { buildAppLink } from "../mail/app-link.js";
import { Mailer } from "../mail/mailer.js";
import { sendInBackground } from "../mail/send-in-background.js";
import type { ThrottleScope } from "./auth.constants.js";
import { toAuthUser } from "./auth-user.js";
import { DeviceService } from "./device.service.js";
import type { DeviceInfo } from "./device-info.js";
import { EmailTokenService } from "./email-token.service.js";
import { hashPassword } from "./password.js";
import { passwordResetMail } from "./password-reset.mail.js";
import { SessionService } from "./session.service.js";
import { ThrottleService } from "./throttle.service.js";
import type { ThrottleSubject } from "./throttle-key.js";

/** In this order: one IP does not sweep many emails, and nobody floods one inbox (decision 9). */
const REQUEST_SCOPES = [
  "reset_request_ip",
  "reset_request_email",
] as const satisfies readonly ThrottleScope[];

/** Cleared after a password change, so the other devices can log in again (decision 6). */
const LOGIN_LOCK_SCOPES = [
  "login_email",
  "login_email_ip",
] as const satisfies readonly ThrottleScope[];

function invalidToken(): BadRequestException {
  const body: ApiError = { code: "invalid_token" };
  return new BadRequestException(body);
}

/** Thrown inside the transaction when the token was lost meanwhile: rolls back, then counts. */
class TokenLost extends Error {}

/**
 * Password recovery by email (section 3; plan 0005). A request always answers the same way, whether
 * the account exists or not; the change by link revokes every session and returns a new one.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly appUrl: string;

  constructor(
    private readonly database: DatabaseService,
    private readonly emailTokens: EmailTokenService,
    private readonly sessions: SessionService,
    private readonly throttle: ThrottleService,
    private readonly mailer: Mailer,
    private readonly devices: DeviceService,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get("APP_URL", { infer: true });
  }

  /**
   * Attempt limits first (rule 11): every request counts, account or not, so a `429` reveals
   * nothing. The email is already normalized by the pipe. An unknown email, or the one of a deleted
   * account (plan 0008), sends nothing; the response is the same `202` (decision 7).
   */
  async request(input: PasswordResetRequest, ip: string): Promise<void> {
    const subject: ThrottleSubject = { email: input.email, ip };
    await this.throttle.hitAll(REQUEST_SCOPES, subject);
    const [user] = await this.database.db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(and(eq(users.email, input.email), isNull(users.deletedAt)))
      .limit(1);
    if (!user) return;
    await this.sendResetLink(user);
  }

  /**
   * Issues a token and sends the link, without the HTTP limits: the support panel (rule 12) may call
   * it. Whoever calls it from the panel records the audit of the action (rule 12); this method does
   * not. The send is not awaited (`sendInBackground`): its failure is logged with `describeError`
   * only, never the message or the recipient. An account deleted meanwhile gets no token and no email
   * (plan 0008).
   */
  async sendResetLink(user: { id: string; email: string }): Promise<void> {
    const token = await this.emailTokens.issue(user.id, "password_reset");
    if (token === null) return;
    const link = buildAppLink(this.appUrl, RESET_PASSWORD_PATH, token);
    sendInBackground(
      this.mailer,
      passwordResetMail(user.email, link),
      this.logger,
      "password reset mail failed",
    );
  }

  /**
   * Changes the password with a link (decisions 5, 6 and 14 of plan 0005; decision 4 of plan 0006):
   * 1. an unknown or expired token takes one `reset_confirm_ip` attempt and answers
   *    `400 invalid_token` (or `429` past the limit) without computing a hash. A valid token never
   *    counts, so whoever shares the IP with someone insisting still gets through;
   * 2. the hash runs outside the transaction (a `503` keeps the token valid and does not count);
   * 3. one transaction, in this order: the UPDATE of the user row first (it locks the row, so a
   *    login in progress, an `issue`, another change and the account deletion wait for it). A
   *    banned account or a banned installation (parts 09 and 17) rolls the transaction back and
   *    gets `403 account_banned`: the password does not change and no session is created. Then the
   *    token is consumed (gone meanwhile → rollback, one attempt and `400`), every session is
   *    deleted (also one created by a login that committed while this waited) and a new one is
   *    created;
   * 4. after the commit, best effort: the login locks of the email are cleared. A failure is logged
   *    and the new session is returned anyway, because the password already changed.
   * Opening the link proves the email is received, so it is marked as verified.
   */
  async confirm(
    input: PasswordResetConfirm,
    ip: string,
    device: DeviceInfo | null = null,
  ): Promise<AuthResponse> {
    const userId = await this.emailTokens.findValid(input.token, "password_reset");
    if (userId === null) return this.refuseToken(ip);
    const passwordHash = await hashPassword(input.password);

    let response: AuthResponse;
    try {
      response = await this.updatePassword(userId, input.token, passwordHash, device);
    } catch (error: unknown) {
      if (error instanceof TokenLost) return this.refuseToken(ip);
      throw error;
    }

    const subject: ThrottleSubject = { email: response.user.email, ip };
    for (const scope of LOGIN_LOCK_SCOPES) {
      try {
        await this.throttle.clear(scope, subject);
      } catch (error: unknown) {
        this.logger.error(describeError(error));
      }
    }
    return response;
  }

  /** Counts one invalid token for the IP: `429` past the limit, otherwise `400 invalid_token`. */
  private async refuseToken(ip: string): Promise<never> {
    await this.throttle.hit("reset_confirm_ip", { email: "", ip });
    throw invalidToken();
  }

  /** Step 3 of `confirm`. Throws `TokenLost` (after the rollback) when the token is gone. */
  private updatePassword(
    userId: string,
    token: string,
    passwordHash: string,
    device: DeviceInfo | null,
  ): Promise<AuthResponse> {
    return this.database.db.transaction(async (tx) => {
      const [user] = await tx
        .update(users)
        .set({
          passwordHash,
          emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`,
          passwordChangedAt: sql`now()`,
        })
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .returning();
      // Deleted while the hash ran (plan 0008): `400`, never a `500` from `users_deleted_final`.
      if (!user) throw new TokenLost();
      // A banned account cannot recover access: the throw rolls back the UPDATE above.
      if (user.bannedAt !== null) {
        const body: ApiError = { code: "account_banned" };
        throw new ForbiddenException(body);
      }
      // Same installation ban as login; the throw rolls back the UPDATE above too.
      if (device !== null && (await this.devices.isInstallationBanned(tx, device.installationId))) {
        const body: ApiError = { code: "account_banned" };
        throw new ForbiddenException(body);
      }
      const consumed = await this.emailTokens.consume(tx, {
        userId,
        token,
        purpose: "password_reset",
      });
      if (!consumed) throw new TokenLost();
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      const session = await this.sessions.create(tx, userId);
      return { token: session, user: toAuthUser(user) };
    });
  }
}
