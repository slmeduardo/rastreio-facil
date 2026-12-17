/**
 * Links sent by email with a token (plans 0005, 0006 and 0014). The API builds them with
 * `linkFragment` and the app reads them with `readLinkFragment`; both sides share these paths, so a
 * new link with a token can only point to a path the app takes the token out of. Plain string code
 * on purpose: this package also runs on React Native, whose `URL` polyfill lacks setters and getters.
 */

/** Screen of the app that opens the password reset link. */
export const RESET_PASSWORD_PATH = "/reset-password";

/** Screen of the app that opens the email verification link. */
export const VERIFY_EMAIL_PATH = "/verify-email";

/**
 * The button of the email verification page, named by the app's "sent" notice (plan 0017). The
 * email of the API names it too (in lowercase until plan 0027 makes it use this).
 */
export const VERIFY_EMAIL_ACTION_LABEL = "Confirmar e-mail";

/** Every path that receives a token in the fragment: the app clears the URL of all of them. */
export const LINK_TOKEN_PATHS = [RESET_PASSWORD_PATH, VERIFY_EMAIL_PATH] as const;
export type LinkTokenPath = (typeof LINK_TOKEN_PATHS)[number];

/** Name of the fragment parameter that carries the token. */
export const LINK_TOKEN_PARAM = "token";

/** "#token=<encoded>": the only place that writes the fragment format. */
export function linkFragment(token: string): string {
  return `#${LINK_TOKEN_PARAM}=${encodeURIComponent(token)}`;
}

/**
 * The token of a `location.hash` ("" or "#…"), or null when there is none. A value with a broken
 * percent-encoding comes back raw: the link arrived, only damaged, and the screen says so.
 */
export function readLinkFragment(hash: string): string | null {
  const body = hash.startsWith("#") ? hash.slice(1) : hash;
  const prefix = `${LINK_TOKEN_PARAM}=`;
  const pair = body.split("&").find((part) => part.startsWith(prefix));
  if (pair === undefined) return null;
  const value = pair.slice(prefix.length);
  if (value === "") return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
