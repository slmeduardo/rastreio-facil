/**
 * A link to a screen of the app with the token in the fragment (`<appUrl><path>#token=<token>`):
 * the fragment never reaches the server that serves the page, its log or the `Referer`. The token is
 * base64url already; `encodeURIComponent` is only defense.
 */
export function buildAppLink(appUrl: string, path: string, token: string): string {
  const url = new URL(path, appUrl);
  url.hash = `token=${encodeURIComponent(token)}`;
  return url.href;
}
