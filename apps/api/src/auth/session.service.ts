import { Injectable } from "@nestjs/common";
import type { AuthUser } from "@rastreio/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { sessions, users } from "../db/schema.js";
import {
  SESSION_MAX_AGE_DAYS,
  SESSION_RENEW_AFTER_DAYS,
  SESSION_TTL_DAYS,
} from "./auth.constants.js";
import { toAuthUser } from "./auth-user.js";
import { generateSessionToken, hashSessionToken } from "./session-token.js";

export interface FoundSession {
  sessionId: string;
  needsRenewal: boolean;
  /** A banned account (part 09): the guard answers 403 account_banned, never renews. */
  banned: boolean;
  user: AuthUser;
}

/**
 * Every deadline uses the database clock (`now()`) and the constants, never the Node clock:
 * expires_at and created_at always come from the same clock.
 */
const TTL = sql`make_interval(days => ${SESSION_TTL_DAYS})`;
const MAX_AGE = sql`make_interval(days => ${SESSION_MAX_AGE_DAYS})`;
const RENEW_BELOW = sql`make_interval(days => ${SESSION_TTL_DAYS - SESSION_RENEW_AFTER_DAYS})`;

@Injectable()
export class SessionService {
  constructor(private readonly database: DatabaseService) {}

  /** Creates a session and returns the raw token: it only exists in the response. */
  async create(executor: DbExecutor, userId: string): Promise<string> {
    const { token, tokenHash } = generateSessionToken();
    await executor.insert(sessions).values({ userId, tokenHash, expiresAt: sql`now() + ${TTL}` });
    return token;
  }

  /**
   * Read only: the valid session for `token`, or null if unknown, expired, past the cap or of a
   * deleted account (defense in depth: the deletion already deletes the sessions, plan 0008).
   */
  async find(token: string): Promise<FoundSession | null> {
    const [row] = await this.database.db
      .select({
        sessionId: sessions.id,
        // Renew when less than TTL - RENEW_AFTER days are left, unless already at the cap.
        needsRenewal: sql<boolean>`(${sessions.expiresAt} < now() + ${RENEW_BELOW} and ${sessions.expiresAt} < ${sessions.createdAt} + ${MAX_AGE})`,
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        emailVerifiedAt: users.emailVerifiedAt,
        notifyByEmail: users.notifyByEmail,
        bannedAt: users.bannedAt,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(
        and(
          eq(sessions.tokenHash, hashSessionToken(token)),
          sql`${sessions.expiresAt} > now()`,
          sql`${sessions.createdAt} > now() - ${MAX_AGE}`,
          isNull(users.deletedAt),
        ),
      )
      .limit(1);
    if (!row) return null;
    return {
      sessionId: row.sessionId,
      needsRenewal: row.needsRenewal,
      banned: row.bannedAt !== null,
      user: toAuthUser(row),
    };
  }

  /** Write only: pushes the deadline to now + TTL, never past created_at + MAX_AGE. */
  async renew(sessionId: string): Promise<void> {
    await this.database.db
      .update(sessions)
      .set({ expiresAt: sql`least(now() + ${TTL}, ${sessions.createdAt} + ${MAX_AGE})` })
      .where(eq(sessions.id, sessionId));
  }

  async revoke(sessionId: string): Promise<void> {
    await this.database.db.delete(sessions).where(eq(sessions.id, sessionId));
  }
}
