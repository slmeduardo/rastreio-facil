import type { LinkToken } from "@/links/use-link-token";
import { maskEmail } from "./mask-email";

/** The last result of a submit that the screen keeps (above the form's `key`). */
export type ResetOutcome =
  | { kind: "signedIn" }
  | { kind: "storeFailed" }
  /** Link results carry the token that produced them: they never apply to another token. */
  | { kind: "invalid" | "incomplete"; token: string }
  | { kind: "tooManyAttempts"; token: string; message: string };

export type ResetPasswordView =
  | { kind: "done" }
  | { kind: "storeFailed" }
  | { kind: "noLink" }
  | { kind: "incomplete" }
  | { kind: "invalid"; message: string | null }
  | { kind: "form"; token: string; signedInAs: string | null; replaced: boolean };

/** A link outcome applies while the token is forgotten or is still the one that produced it. */
function appliesTo(link: LinkToken, token: string): boolean {
  return link.kind === "none" || (link.kind === "ready" && link.token === token);
}

/**
 * What the new password screen shows (plan 0015, Solução 2), in this order:
 * 1. a changed password ends the flow, whatever the link (a new link may have arrived meanwhile);
 * 2. a link outcome, while it applies (a cut link or another token makes it stale);
 * 3. no link; 4. a cut link; 5. the form, with the signed-in email masked.
 */
export function resetPasswordView(input: {
  link: LinkToken;
  replaced: boolean;
  outcome: ResetOutcome | null;
  signedInEmail: string | null;
}): ResetPasswordView {
  const { link, replaced, outcome, signedInEmail } = input;
  if (outcome !== null) {
    switch (outcome.kind) {
      case "signedIn":
        return { kind: "done" };
      case "storeFailed":
        return { kind: "storeFailed" };
      case "invalid":
        if (appliesTo(link, outcome.token)) return { kind: "invalid", message: null };
        break;
      case "incomplete":
        if (appliesTo(link, outcome.token)) return { kind: "incomplete" };
        break;
      case "tooManyAttempts":
        if (appliesTo(link, outcome.token)) return { kind: "invalid", message: outcome.message };
        break;
      default: {
        const _exhaustive: never = outcome;
        return _exhaustive;
      }
    }
  }
  switch (link.kind) {
    case "none":
      return { kind: "noLink" };
    case "malformed":
      return { kind: "incomplete" };
    case "ready":
      return {
        kind: "form",
        token: link.token,
        signedInAs: signedInEmail === null ? null : maskEmail(signedInEmail),
        replaced,
      };
    default: {
      const _exhaustive: never = link;
      return _exhaustive;
    }
  }
}
