import {
  ConflictException,
  Injectable,
  type OnModuleInit,
  UnauthorizedException,
} from "@nestjs/common";
import {
  type ApiError,
  type AuthResponse,
  CURRENT_TERMS_VERSION,
  type LoginRequest,
  type SignupRequest,
} from "@rastreio/shared";
import { eq } from "drizzle-orm";
import { isUniqueViolation } from "../common/db-errors.js";
import { CapacityExceededError, TooManyAttemptsException } from "../common/http-errors.js";
import { DatabaseService } from "../db/database.service.js";
import { termsAcceptances, users } from "../db/schema.js";
import { type ThrottleScope, USERS_EMAIL_UNIQUE } from "./auth.constants.js";
import { toAuthUser } from "./auth-user.js";
import { getDummyHash, hashPassword, verifyPassword } from "./password.js";
import { SessionService } from "./session.service.js";
import { ThrottleService } from "./throttle.service.js";
import type { ThrottleSubject } from "./throttle-key.js";

function conflict(body: ApiError): ConflictException {
  return new ConflictException(body);
}

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    private readonly database: DatabaseService,
    private readonly sessions: SessionService,
    private readonly throttle: ThrottleService,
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
  async signup(input: SignupRequest, ip: string): Promise<AuthResponse> {
    const subject: ThrottleSubject = { email: input.email, ip };
    await this.throttle.hit("signup_ip", subject);
    // Before the hash, so an outdated app is turned away cheaply.
    if (input.acceptedTermsVersion !== CURRENT_TERMS_VERSION) {
      throw conflict({ code: "terms_outdated" });
    }
    const passwordHash = await this.refundOnCapacity(["signup_ip"], subject, () =>
      hashPassword(input.password),
    );

    try {
      return await this.database.db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({ email: input.email, passwordHash, role: input.role })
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
  }

  /**
   * Same answer for an unknown email and a wrong password, after the same amount of work.
   * Attempt limits first (rule 11), in this order, each one stopping the next: `login_ip` (only
   * failures count), `login_email_ip` (brute force from one IP) and `login_email` (distributed
   * ceiling). A blocked attempt never computes a hash, and gives back the scopes taken before the one
   * that blocked it (so insisting on one locked email does not lock the whole IP). A success refunds
   * `login_ip` and clears both email scopes; a wrong password gives nothing back.
   */
  async login(input: LoginRequest, ip: string): Promise<AuthResponse> {
    const subject: ThrottleSubject = { email: input.email, ip };
    const taken: ThrottleScope[] = [];
    for (const scope of ["login_ip", "login_email_ip", "login_email"] as const) {
      try {
        await this.throttle.hit(scope, subject);
      } catch (error: unknown) {
        if (error instanceof TooManyAttemptsException) await this.refundAll(taken, subject);
        throw error;
      }
      taken.push(scope);
    }

    const { user, valid } = await this.refundOnCapacity(taken, subject, async () => {
      const [found] = await this.database.db
        .select()
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);
      const matches = await verifyPassword(
        input.password,
        found?.passwordHash ?? (await getDummyHash()),
      );
      return { user: found, valid: matches };
    });
    if (!user || !valid) {
      const body: ApiError = { code: "invalid_credentials" };
      throw new UnauthorizedException(body);
    }

    await this.throttle.refund("login_ip", subject);
    await this.throttle.clear("login_email_ip", subject);
    await this.throttle.clear("login_email", subject);
    const token = await this.sessions.create(this.database.db, user.id);
    return { token, user: toAuthUser(user) };
  }

  /**
   * Runs the part with a password hash. Refused for capacity (503), the attempt tested no password:
   * the scopes it took are given back before the error goes on, so retrying a burst never ends in
   * 429.
   */
  private async refundOnCapacity<T>(
    taken: readonly ThrottleScope[],
    subject: ThrottleSubject,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error: unknown) {
      if (error instanceof CapacityExceededError) await this.refundAll(taken, subject);
      throw error;
    }
  }

  /** Gives back one attempt in each scope taken by an attempt that tested no password. */
  private async refundAll(
    taken: readonly ThrottleScope[],
    subject: ThrottleSubject,
  ): Promise<void> {
    for (const scope of taken) {
      await this.throttle.refund(scope, subject);
    }
  }
}
