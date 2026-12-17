import { type AuthResponse, authResponseSchema, authUserSchema } from "@rastreio/shared";

// Platform-free part of the device session, shared by session-storage.ts and .web.ts (on web,
// "./session-storage" resolves to the .web.ts file, so the shared code cannot live there).

/** `{ token, user }`: the token in the opaque format and the user the app opens with offline. */
export const storedSessionSchema = authResponseSchema;
export type StoredSession = AuthResponse;

/** The device session. Resolved per platform by Metro (the `.web.ts` file uses browser storage). */
export type SessionStorage = {
  /** `null` when there is no session, or it was unreadable or outside the schema (then deleted). */
  read(): Promise<StoredSession | null>;
  /** Rejects, without writing, for a session outside the schema; propagates storage failures. */
  write(session: StoredSession): Promise<void>;
  clear(): Promise<void>;
};

/** The `user.id` that owns the account-scoped data on the device (only the id, no email). */
export type AccountOwnerStorage = {
  read(): Promise<string | null>;
  write(userId: string): Promise<void>;
  clear(): Promise<void>;
};

export const SESSION_KEY = "rastreio.session";
export const ACCOUNT_OWNER_KEY = "rastreio.account-owner";

const userIdSchema = authUserSchema.shape.id;

export function parseStoredSession(raw: string): StoredSession | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = storedSessionSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export function parseAccountOwner(raw: string): string | null {
  const parsed = userIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Validated before writing: a token outside the format fails the sign-in, not the next launch. */
export function serializeSession(session: StoredSession): string {
  const parsed = storedSessionSchema.safeParse(session);
  if (!parsed.success) {
    throw new Error("session outside the stored format");
  }
  return JSON.stringify(parsed.data);
}

export function assertAccountOwner(userId: string): string {
  if (parseAccountOwner(userId) === null) {
    throw new Error("account owner outside the stored format");
  }
  return userId;
}
