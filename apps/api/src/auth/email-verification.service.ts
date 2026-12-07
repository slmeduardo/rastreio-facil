import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { ApiError, AuthUser, EmailVerificationConfirm } from "@rastreio/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Env } from "../config/env.js";
import { DatabaseService } from "../db/database.service.js";
import { users } from "../db/schema.js";
import { buildAppLink } from "../mail/app-link.js";
import { Mailer } from "../mail/mailer.js";
import { sendInBackground } from "../mail/send-in-background.js";
import { VERIFY_EMAIL_PATH } from "./auth.constants.js";
import { EmailTokenService } from "./email-token.service.js";
import { emailVerificationMail } from "./email-verification.mail.js";
import { ThrottleService } from "./throttle.service.js";

function invalidToken(): BadRequestException {
  const body: ApiError = { code: "invalid_token" };
  return new BadRequestException(body);
}

/** Thrown inside the transaction when the token was lost meanwhile: rolls back, then counts. */
class TokenLost extends Error {}

/**
 * Email verification by link (section 3; plan 0006). Login stays free: the verification is only
 * required to withdraw (rule 4.5, plan 0021). The request needs the driver's session (the recipient
 * is the session's own email); the confirmation is public, because the link may open in a browser
 * without a session: the token is the credential.
 */
@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger(EmailVerificationService.name);
  private readonly appUrl: string;

  constructor(
    private readonly database: DatabaseService,
    private readonly emailTokens: EmailTokenService,
    private readonly throttle: ThrottleService,
    private readonly mailer: Mailer,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get("APP_URL", { infer: true });
  }

  /**
   * Decision 2, in this order:
   * 1. an account already verified gets nothing and takes no attempt (the SessionGuard read the user
   *    from the database in this same request, so the value is current);
   * 2. one `verify_request_email` attempt, keyed by the email (the limit protects the inbox); a
   *    `429` issues nothing and sends nothing;
   * 3. the link is issued and sent in the background.
   * The `ip` only completes the `ThrottleSubject`.
   */
  async request(user: AuthUser, ip: string): Promise<void> {
    if (user.emailVerified) return;
    await this.throttle.hit("verify_request_email", { email: user.email, ip });
    await this.sendVerificationLink(user.id);
  }

  /**
   * Issues a token and sends the link, without the HTTP limits: the support panel (rule 12) may call
   * it. Whoever calls it from the panel records the audit of the action (rule 12); this method does
   * not. The email says the role and the signup date (decision 8). The send is not awaited
   * (`sendInBackground`): its failure is logged with `describeError` only. An unknown or deleted
   * account (plan 0008), also one deleted before `issue`, gets nothing and nothing is thrown.
   */
  async sendVerificationLink(userId: string): Promise<void> {
    const [user] = await this.database.db
      .select({ email: users.email, role: users.role, createdAt: users.createdAt })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);
    if (!user) return;
    const token = await this.emailTokens.issue(userId, "email_verification");
    if (token === null) return;
    const link = buildAppLink(this.appUrl, VERIFY_EMAIL_PATH, token);
    sendInBackground(
      this.mailer,
      emailVerificationMail(user.email, link, user),
      this.logger,
      "email verification mail failed",
    );
  }

  /**
   * Decision 3, with the lock order of the password change (`users` first, no deadlock cycle):
   * 1. `findValid` (one indexed SELECT);
   * 2. unknown, expired, used or of another purpose → one `verify_confirm_ip` attempt and
   *    `400 invalid_token` (`429` past the limit). A valid token never counts (decision 4);
   * 3. one transaction: the UPDATE of the user row (locks it; `coalesce` keeps the date of the first
   *    verification, so confirming again is idempotent), then the token is consumed. Gone meanwhile
   *    → rollback, one attempt and `400`;
   * 4. sessions and password reset tokens are left alone.
   */
  async confirm(input: EmailVerificationConfirm, ip: string): Promise<void> {
    const userId = await this.emailTokens.findValid(input.token, "email_verification");
    if (userId === null) return this.refuseToken(ip);
    try {
      await this.markVerified(userId, input.token);
    } catch (error: unknown) {
      if (error instanceof TokenLost) return this.refuseToken(ip);
      throw error;
    }
  }

  /** Counts one invalid token for the IP: `429` past the limit, otherwise `400 invalid_token`. */
  private async refuseToken(ip: string): Promise<never> {
    await this.throttle.hit("verify_confirm_ip", { email: "", ip });
    throw invalidToken();
  }

  /** Step 3 of `confirm`. Throws `TokenLost` (after the rollback) when the token is gone. */
  private async markVerified(userId: string, token: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const [user] = await tx
        .update(users)
        .set({ emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())` })
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .returning({ id: users.id });
      // Deleted meanwhile (plan 0008): `400`, never a `500` from `users_deleted_final`.
      if (!user) throw new TokenLost();
      const consumed = await this.emailTokens.consume(tx, {
        userId,
        token,
        purpose: "email_verification",
      });
      if (!consumed) throw new TokenLost();
    });
  }
}
