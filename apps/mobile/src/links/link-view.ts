import type { ClientError } from "@/api/client";
import { messageForError } from "@/api/error-messages";
import { LINK_TOO_MANY_ATTEMPTS } from "./link-messages";
import type { LinkToken } from "./use-link-token";

// Screen file of the link screens (plan 0017): the state of a link screen, generic over the
// screen's final outcomes. One name per link state in the whole module (`noLink`, `incomplete`,
// `invalid`, `ready`); the raw `LinkToken` (`none`/`malformed`/`ready`) is only read here.

/** A link result of a confirmation: carries the token that produced it (never applies to another). */
export type LinkOutcome =
  | { kind: "invalid" | "incomplete"; token: string }
  | { kind: "tooManyAttempts"; token: string; message: string };

/** What a link screen shows when its link cannot be used (the `LinkProblem` input). */
export type LinkProblemView =
  | { kind: "noLink" }
  | { kind: "incomplete" }
  | { kind: "invalid"; message: string | null };

/** `F`: the screen's final outcomes, returned as they are. */
export type LinkView<F> = F | LinkProblemView | { kind: "ready"; token: string; replaced: boolean };

/** A link outcome applies while the token is forgotten or is still the one that produced it. */
function appliesTo(link: LinkToken, token: string): boolean {
  return link.kind === "none" || (link.kind === "ready" && link.token === token);
}

function problemOf(outcome: LinkOutcome): LinkProblemView {
  switch (outcome.kind) {
    case "invalid":
      return { kind: "invalid", message: null };
    case "incomplete":
      return { kind: "incomplete" };
    case "tooManyAttempts":
      return { kind: "invalid", message: outcome.message };
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
}

/**
 * Pure (0015, Solução 2): 1. a final outcome wins over any link; 2. a link outcome while it applies
 * (the token is forgotten or is still the one that produced it); 3. no link; 4. a cut link; 5. ready.
 */
export function linkView<F extends { kind: string }>(input: {
  link: LinkToken;
  replaced: boolean;
  outcome: LinkOutcome | F | null;
  isFinal: (outcome: LinkOutcome | F) => outcome is F;
}): LinkView<F> {
  const { link, replaced, outcome, isFinal } = input;
  if (outcome !== null) {
    if (isFinal(outcome)) {
      return outcome;
    }
    if (appliesTo(link, outcome.token)) {
      return problemOf(outcome);
    }
  }
  switch (link.kind) {
    case "none":
      return { kind: "noLink" };
    case "malformed":
      return { kind: "incomplete" };
    case "ready":
      return { kind: "ready", token: link.token, replaced };
    default: {
      const _exhaustive: never = link;
      return _exhaustive;
    }
  }
}

/**
 * Pure: the link outcome of a failed confirmation. `null` means "not about the link: the screen
 * decides" (`503`, network, unexpected, `invalid_body` without `token`; the token stays).
 * `invalid_token` → invalid; `too_many_attempts` → the `LINK_TOO_MANY_ATTEMPTS` text with its wait
 * (only invalid tokens are counted); `invalid_body` with `token` → incomplete.
 */
export function linkOutcomeFor(error: ClientError, token: string): LinkOutcome | null {
  if (error.kind !== "api") {
    return null;
  }
  switch (error.error.code) {
    case "invalid_token":
      return { kind: "invalid", token };
    case "too_many_attempts":
      return {
        kind: "tooManyAttempts",
        token,
        message: messageForError(error, { too_many_attempts: LINK_TOO_MANY_ATTEMPTS }),
      };
    case "invalid_body":
      // The same cut text as a malformed link: the token stays.
      return error.error.fields.includes("token") ? { kind: "incomplete", token } : null;
    default:
      return null;
  }
}

/** `invalid` and `tooManyAttempts` forget the token (it never passes again); `incomplete` keeps it. */
export function forgetsToken(outcome: LinkOutcome): boolean {
  return outcome.kind !== "incomplete";
}
