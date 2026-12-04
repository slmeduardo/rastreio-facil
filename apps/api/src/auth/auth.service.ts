import { ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import {
  type ApiError,
  type AuthResponse,
  CURRENT_TERMS_VERSION,
  type LoginRequest,
  type SignupRequest,
} from "@rastreio/shared";
import { eq } from "drizzle-orm";
import { isUniqueViolation } from "../common/db-errors.js";
import { DatabaseService } from "../db/database.service.js";
import { termsAcceptances, users } from "../db/schema.js";
import { USERS_EMAIL_UNIQUE } from "./auth.constants.js";
import { toAuthUser } from "./auth-user.js";
import { getDummyHash, hashPassword, verifyPassword } from "./password.js";
import { SessionService } from "./session.service.js";

function conflict(body: ApiError): ConflictException {
  return new ConflictException(body);
}

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly sessions: SessionService,
  ) {}

  /**
   * Creates the account, records the acceptance of the current terms (section 13) and logs in.
   * A repeated email is caught by the unique index, which also covers two simultaneous signups.
   */
  async signup(input: SignupRequest): Promise<AuthResponse> {
    // Before the hash, so an outdated app is turned away cheaply.
    if (input.acceptedTermsVersion !== CURRENT_TERMS_VERSION) {
      throw conflict({ code: "terms_outdated" });
    }
    const passwordHash = await hashPassword(input.password);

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

  /** Same answer for an unknown email and a wrong password, after the same amount of work. */
  async login(input: LoginRequest): Promise<AuthResponse> {
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    const valid = await verifyPassword(
      input.password,
      user?.passwordHash ?? (await getDummyHash()),
    );
    if (!user || !valid) {
      const body: ApiError = { code: "invalid_credentials" };
      throw new UnauthorizedException(body);
    }
    const token = await this.sessions.create(this.database.db, user.id);
    return { token, user: toAuthUser(user) };
  }
}
