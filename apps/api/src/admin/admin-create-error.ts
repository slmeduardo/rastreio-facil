import { describeError } from "../common/safe-exception.filter.js";

/** Errors raised by admin:create itself: their message is written here and safe to print. */
export class AdminCreateError extends Error {}

/**
 * Sanitized failure message of admin:create: our own validation messages are printed as written;
 * anything else (database driver errors, which can carry parameters such as the e-mail and password
 * hash) goes through `describeError`, which only includes allowlisted error metadata.
 */
export function describeAdminCreateError(error: unknown): string {
  return error instanceof AdminCreateError ? error.message : describeError(error);
}
