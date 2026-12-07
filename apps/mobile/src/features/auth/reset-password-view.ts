import { type LinkOutcome, type LinkView, linkView } from "@/links/link-view";
import type { LinkToken } from "@/links/use-link-token";
import { maskEmail } from "./mask-email";

/** A changed password ends the flow, whatever the link (a new link may have arrived meanwhile). */
export type ResetFinal = { kind: "signedIn" } | { kind: "storeFailed" };

export function isResetFinal(outcome: LinkOutcome | ResetFinal): outcome is ResetFinal {
  return outcome.kind === "signedIn" || outcome.kind === "storeFailed";
}

export type ResetPasswordView =
  | Exclude<LinkView<ResetFinal>, { kind: "ready" }>
  | { kind: "ready"; token: string; signedInAs: string | null; replaced: boolean };

/**
 * What the new password screen shows (plan 0015, Solução 2): the precedence of `linkView`, with the
 * signed-in email masked on the form.
 */
export function resetPasswordView(input: {
  link: LinkToken;
  replaced: boolean;
  outcome: LinkOutcome | ResetFinal | null;
  signedInEmail: string | null;
}): ResetPasswordView {
  const { link, replaced, outcome, signedInEmail } = input;
  const view = linkView({ link, replaced, outcome, isFinal: isResetFinal });
  if (view.kind !== "ready") {
    return view;
  }
  return { ...view, signedInAs: signedInEmail === null ? null : maskEmail(signedInEmail) };
}
