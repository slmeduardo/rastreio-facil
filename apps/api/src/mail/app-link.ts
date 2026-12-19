import { type LinkTokenPath, linkFragment } from "@rastreio/shared";

/**
 * A link to a screen of the app with the token in the fragment (`<appUrl><path>#token=<token>`):
 * the fragment never reaches the server that serves the page, its log or the `Referer`. The path is
 * one of `LINK_TOKEN_PATHS`, so the app always takes the token out of the URL (plan 0014). The
 * token is base64url already; the encoding in `linkFragment` is only defense.
 */
export function buildAppLink(appUrl: string, path: LinkTokenPath, token: string): string {
  const url = new URL(path, appUrl);
  url.hash = linkFragment(token);
  return url.href;
}

/** Link without a token, to open the app (notifications of part 08). */
export function appHomeLink(appUrl: string): string {
  return new URL("/", appUrl).href;
}
