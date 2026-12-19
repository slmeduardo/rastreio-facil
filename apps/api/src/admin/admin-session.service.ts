import { Injectable } from "@nestjs/common";
import type { AdminRole } from "@rastreio/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import { generateSessionToken, hashSessionToken } from "../auth/session-token.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { adminSessions, admins } from "../db/schema.js";
import { ADMIN_SESSION_IDLE_MINUTES, ADMIN_SESSION_TTL_HOURS } from "./admin.constants.js";

export interface FoundAdminSession {
  sessionId: string;
  admin: {
    id: string;
    email: string;
    role: AdminRole;
  };
}

/**
 * Admin sessions (part 12): opaque token in `x-admin-session`, stored only as `sha256(token)`.
 * Every deadline uses the database clock: 30 min idle (`last_seen_at`) and 8 h absolute
 * (`expires_at = created_at + 8 h`). A disabled admin has no valid session.
 */
@Injectable()
export class AdminSessionService {
  constructor(private readonly database: DatabaseService) {}

  async create(executor: DbExecutor, adminId: string, ip: string): Promise<string> {
    const { token, tokenHash } = generateSessionToken();
    const ttl = sql`make_interval(hours => ${ADMIN_SESSION_TTL_HOURS})`;
    await executor.insert(adminSessions).values({
      adminId,
      tokenHash,
      ip,
      createdAt: sql`now()`,
      lastSeenAt: sql`now()`,
      expiresAt: sql`now() + ${ttl}`,
    });
    return token;
  }

  async find(token: string): Promise<FoundAdminSession | null> {
    const idle = sql`make_interval(mins => ${ADMIN_SESSION_IDLE_MINUTES})`;
    const [row] = await this.database.db
      .select({
        sessionId: adminSessions.id,
        id: admins.id,
        email: admins.email,
        role: admins.role,
      })
      .from(adminSessions)
      .innerJoin(admins, eq(admins.id, adminSessions.adminId))
      .where(
        and(
          eq(adminSessions.tokenHash, hashSessionToken(token)),
          sql`${adminSessions.expiresAt} > now()`,
          sql`${adminSessions.lastSeenAt} > now() - ${idle}`,
          isNull(admins.disabledAt),
        ),
      )
      .limit(1);
    if (!row) return null;
    return {
      sessionId: row.sessionId,
      admin: { id: row.id, email: row.email, role: row.role },
    };
  }

  async touch(sessionId: string): Promise<void> {
    await this.database.db
      .update(adminSessions)
      .set({ lastSeenAt: sql`now()` })
      .where(eq(adminSessions.id, sessionId));
  }

  async revoke(sessionId: string): Promise<void> {
    await this.database.db.delete(adminSessions).where(eq(adminSessions.id, sessionId));
  }
}
