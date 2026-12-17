import { type LinkTokenPath, opaqueTokenSchema } from "@rastreio/shared";
import { useRef, useSyncExternalStore } from "react";
import { type LinkTokenStore, linkTokens } from "./link-token";

// Screen file of the link screens (plan 0015), not a boot file: no boot file imports it.

export type LinkToken =
  | { kind: "none" }
  /** `raw` only tells the screen that another value arrived: never drawn, logged nor sent. */
  | { kind: "malformed"; raw: string }
  | { kind: "ready"; token: string };

/** Pure: the token kept for a path, classified with `opaqueTokenSchema`. */
export function classifyLinkToken(raw: string | null): LinkToken {
  if (raw === null) {
    return { kind: "none" };
  }
  return opaqueTokenSchema.safeParse(raw).success
    ? { kind: "ready", token: raw }
    : { kind: "malformed", raw };
}

/**
 * The link token of `path`. `replaced`: this mount already saw another token for the path (a new
 * link arrived); it stays `true` until the screen unmounts. The first token after none, or the
 * same token again after a `forget` (the invalid link opened again), is not a replacement.
 */
export function useLinkToken(
  path: LinkTokenPath,
  store: LinkTokenStore = linkTokens,
): { link: LinkToken; replaced: boolean } {
  const read = () => store.get(path);
  const raw = useSyncExternalStore(store.subscribe, read, read);
  // Computed in render, so the notice and the new form show up in the same render. Idempotent:
  // a second render with the same value changes nothing (StrictMode).
  /* eslint-disable react-hooks/refs */
  const seen = useRef<{ last: string | null; replaced: boolean }>({ last: null, replaced: false });
  if (raw !== null) {
    if (seen.current.last !== null && seen.current.last !== raw) {
      seen.current.replaced = true;
    }
    seen.current.last = raw;
  }
  return { link: classifyLinkToken(raw), replaced: seen.current.replaced };
  /* eslint-enable react-hooks/refs */
}

/**
 * Forgets the path only if it still holds `token`: the answer to an old token can arrive after a
 * new link, and the new link is never dropped.
 */
export function forgetIfCurrent(store: LinkTokenStore, path: LinkTokenPath, token: string): void {
  if (store.get(path) === token) {
    store.forget(path);
  }
}
