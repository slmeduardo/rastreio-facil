import { Injectable } from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";
import { type Database, DatabaseService } from "../db/database.service.js";
import { emailTokens, users } from "../db/schema.js";
import {
  EMAIL_TOKEN_MAX_VALID,
  EMAIL_TOKEN_TTL_MINUTES,
  type EmailTokenPurpose,
} from "./auth.constants.js";
import { generateSessionToken, hashSessionToken, isWellFormedToken } from "./session-token.js";

/** Anything that can delete: the database or a transaction. */
type Executor = Pick<Database, "delete">;

export interface ConsumeInput {
  userId: string;
  token: string;
  purpose: EmailTokenPurpose;
}

/**
 * Single-use tokens sent by email (section 3; decisions 1 to 4 of plan 0005). The database keeps only
 * `sha256(token)`; every deadline uses the database clock. At most `EMAIL_TOKEN_MAX_VALID` valid
 * tokens per user and purpose, so asking again never kills a link already in hand; using one deletes
 * them all.
 */
@Injectable()
export class EmailTokenService {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Issues a token and returns it raw: it only exists in the email. In one short transaction:
   * locks the user row (serializes requests of the same account and the password change, which
   * starts with an UPDATE of that row), deletes the user's expired tokens of this purpose and the
   * ones beyond the newest `EMAIL_TOKEN_MAX_VALID - 1` valid, then inserts the new one.
   * Throws when the user does not exist (nothing is issued).
   */
  async issue(userId: string, purpose: EmailTokenPurpose): Promise<string> {
    const { token, tokenHash } = generateSessionToken();
    const keep = EMAIL_TOKEN_MAX_VALID - 1;
    const ttl = sql`make_interval(mins => ${EMAIL_TOKEN_TTL_MINUTES[purpose]})`;
    await this.database.db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .for("no key update");
      if (!user) throw new Error("user not found");
      await tx.execute(
        sql`delete from email_tokens
          where user_id = ${userId} and purpose = ${purpose}
            and (expires_at <= now()
                 or id not in (select id from email_tokens
                               where user_id = ${userId} and purpose = ${purpose}
                                 and expires_at > now()
                               order by created_at desc, id desc
                               limit ${keep}))`,
      );
      await tx
        .insert(emailTokens)
        .values({ userId, purpose, tokenHash, expiresAt: sql`now() + ${ttl}` });
    });
    return token;
  }

  /**
   * Read only: the user of a valid token, or null. A malformed token never reaches the database.
   * Cheap on purpose: the password change calls it before computing any hash.
   */
  async findValid(token: string, purpose: EmailTokenPurpose): Promise<string | null> {
    if (!isWellFormedToken(token)) return null;
    const [row] = await this.database.db
      .select({ userId: emailTokens.userId })
      .from(emailTokens)
      .where(
        and(
          eq(emailTokens.tokenHash, hashSessionToken(token)),
          eq(emailTokens.purpose, purpose),
          sql`${emailTokens.expiresAt} > now()`,
        ),
      )
      .limit(1);
    return row?.userId ?? null;
  }

  /**
   * Uses the token: `DELETE … RETURNING`, so among simultaneous uses only one gets the row. On
   * success, deletes every other token of the same user and purpose. Returns false when the token is
   * unknown, expired, of another user or purpose, or already used. Runs inside the caller's
   * transaction, after the UPDATE that locks the user row.
   */
  async consume(executor: Executor, { userId, token, purpose }: ConsumeInput): Promise<boolean> {
    if (!isWellFormedToken(token)) return false;
    const consumed = await executor
      .delete(emailTokens)
      .where(
        and(
          eq(emailTokens.tokenHash, hashSessionToken(token)),
          eq(emailTokens.purpose, purpose),
          eq(emailTokens.userId, userId),
          sql`${emailTokens.expiresAt} > now()`,
        ),
      )
      .returning({ id: emailTokens.id });
    if (consumed.length === 0) return false;
    await executor
      .delete(emailTokens)
      .where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose)));
    return true;
  }
}
