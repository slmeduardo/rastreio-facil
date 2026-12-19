/** The closed list of destinations after signing in. A value outside it is ignored. */
export const LOGIN_NEXT = { "delete-account": "/delete-account" } as const;

export type LoginNext = keyof typeof LOGIN_NEXT;

/**
 * Parses the `next` search param: only the keys of `LOGIN_NEXT` are valid, never a path or a
 * URL. Anything else (a path, an URL, an array, an empty value) is ignored.
 */
export function parseLoginNext(value: unknown): LoginNext | null {
  if (typeof value !== "string" || value.length === 0) {
    return null;
  }
  if (!Object.hasOwn(LOGIN_NEXT, value)) {
    return null;
  }
  return value as LoginNext;
}
