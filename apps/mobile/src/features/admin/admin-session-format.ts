import { type AdminVerifyResponse, adminVerifyResponseSchema } from "@rastreio/shared";

/** The support panel session kept for the current browser tab: token and who signed in. */
export type AdminSession = AdminVerifyResponse;

export const ADMIN_SESSION_KEY = "rastreio.admin-session";

export function parseAdminSession(raw: string | null): AdminSession | null {
  if (raw === null) {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = adminVerifyResponseSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export function serializeAdminSession(session: AdminSession): string {
  const parsed = adminVerifyResponseSchema.safeParse(session);
  if (!parsed.success) {
    throw new Error("admin session outside the stored format");
  }
  return JSON.stringify(parsed.data);
}
