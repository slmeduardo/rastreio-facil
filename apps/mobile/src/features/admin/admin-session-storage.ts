import type { AdminSession } from "./admin-session-format";

// Native platforms only show "Disponível só no site.": there is no browser storage to use.

export function readAdminSession(): AdminSession | null {
  return null;
}

export function writeAdminSession(_session: AdminSession): void {}

export function clearAdminSession(_expectedToken?: string): void {}
