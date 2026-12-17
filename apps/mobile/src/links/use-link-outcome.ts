import type { LinkTokenPath } from "@rastreio/shared";
import { useCallback, useState } from "react";
import { linkTokens } from "./link-token";
import { forgetsToken, type LinkOutcome } from "./link-view";
import { forgetIfCurrent } from "./use-link-token";

// Screen file of the link screens (plan 0017), not a boot file: no boot file imports it.

/**
 * The last result of a link screen, kept above the form's `key` (a new token remounts the form,
 * never this). A final outcome wins for good: a later answer (an older form still running) never
 * replaces it. The outcome is stored before the token is forgotten, so the view never shows
 * "no link" in between.
 */
export function useLinkOutcome<F extends { kind: string }>(
  path: LinkTokenPath,
  isFinal: (outcome: LinkOutcome | F) => outcome is F,
): {
  outcome: LinkOutcome | F | null;
  /** Keeps a final outcome for good; stores `next` first, then forgets `token` (if it is still the
   * path's) when `next` is final or `forgetsToken(next)`. */
  report(next: LinkOutcome | F, token: string): void;
} {
  const [outcome, setOutcome] = useState<LinkOutcome | F | null>(null);
  const report = useCallback(
    (next: LinkOutcome | F, token: string) => {
      setOutcome((current) => (current !== null && isFinal(current) ? current : next));
      if (isFinal(next) || forgetsToken(next)) {
        forgetIfCurrent(linkTokens, path, token);
      }
    },
    [path, isFinal],
  );
  return { outcome, report };
}
