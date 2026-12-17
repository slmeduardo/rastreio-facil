import type { ApiError } from "@rastreio/shared";
import type { ClientError } from "@/api/client";
import {
  forgetsToken,
  type LinkOutcome,
  type LinkView,
  linkOutcomeFor,
  linkView,
} from "./link-view";
import type { LinkToken } from "./use-link-token";

const T = "t".repeat(43);
const OTHER = "o".repeat(43);
const WAIT =
  "Link inválido ou muitas tentativas. Tente de novo em 12 minutos ou peça um link novo.";

/** A screen's final outcome, for the generic precedence. */
type Done = { kind: "done" };
const isDone = (outcome: LinkOutcome | Done): outcome is Done => outcome.kind === "done";

const LINKS: Record<"none" | "same" | "other" | "malformed", LinkToken> = {
  none: { kind: "none" },
  same: { kind: "ready", token: T },
  other: { kind: "ready", token: OTHER },
  malformed: { kind: "malformed", raw: "cortado" },
};

const OUTCOMES: Record<
  "null" | "invalid" | "incomplete" | "tooManyAttempts" | "done",
  LinkOutcome | Done | null
> = {
  null: null,
  invalid: { kind: "invalid", token: T },
  incomplete: { kind: "incomplete", token: T },
  tooManyAttempts: { kind: "tooManyAttempts", token: T, message: WAIT },
  done: { kind: "done" },
};

const ready = (token: string): LinkView<Done> => ({ kind: "ready", token, replaced: false });

// The whole precedence table: outcome × link, each result written out.
const TABLE: [keyof typeof OUTCOMES, keyof typeof LINKS, LinkView<Done>][] = [
  ["null", "none", { kind: "noLink" }],
  ["null", "same", ready(T)],
  ["null", "other", ready(OTHER)],
  ["null", "malformed", { kind: "incomplete" }],
  ["invalid", "none", { kind: "invalid", message: null }],
  ["invalid", "same", { kind: "invalid", message: null }],
  ["invalid", "other", ready(OTHER)],
  ["invalid", "malformed", { kind: "incomplete" }],
  ["incomplete", "none", { kind: "incomplete" }],
  ["incomplete", "same", { kind: "incomplete" }],
  ["incomplete", "other", ready(OTHER)],
  ["incomplete", "malformed", { kind: "incomplete" }],
  ["tooManyAttempts", "none", { kind: "invalid", message: WAIT }],
  ["tooManyAttempts", "same", { kind: "invalid", message: WAIT }],
  ["tooManyAttempts", "other", ready(OTHER)],
  ["tooManyAttempts", "malformed", { kind: "incomplete" }],
  ["done", "none", { kind: "done" }],
  ["done", "same", { kind: "done" }],
  ["done", "other", { kind: "done" }],
  ["done", "malformed", { kind: "done" }],
];

describe("linkView", () => {
  it.each(TABLE)("outcome %s, link %s", (outcome, link, expected) => {
    expect(
      linkView({ link: LINKS[link], replaced: false, outcome: OUTCOMES[outcome], isFinal: isDone }),
    ).toEqual(expected);
  });

  it("ready passes replaced on", () => {
    expect(linkView({ link: LINKS.same, replaced: true, outcome: null, isFinal: isDone })).toEqual({
      kind: "ready",
      token: T,
      replaced: true,
    });
  });
});

function apiError(error: ApiError, retryAfterSeconds: number | null = null): ClientError {
  return { kind: "api", status: 400, error, retryAfterSeconds };
}

describe("linkOutcomeFor", () => {
  it.each<[string, ClientError, LinkOutcome | null]>([
    ["invalid_token", apiError({ code: "invalid_token" }), { kind: "invalid", token: T }],
    [
      "429 with Retry-After: 720",
      apiError({ code: "too_many_attempts" }, 720),
      { kind: "tooManyAttempts", token: T, message: WAIT },
    ],
    [
      "invalid_body with token",
      apiError({ code: "invalid_body", fields: ["token"] }),
      { kind: "incomplete", token: T },
    ],
    ["invalid_body with password", apiError({ code: "invalid_body", fields: ["password"] }), null],
    ["503", apiError({ code: "service_unavailable" }, 2), null],
    ["network", { kind: "network" }, null],
    ["unexpected", { kind: "unexpected", status: 500 }, null],
  ])("%s", (_name, error, expected) => {
    expect(linkOutcomeFor(error, T)).toEqual(expected);
  });
});

describe("forgetsToken", () => {
  it.each<[LinkOutcome, boolean]>([
    [{ kind: "invalid", token: T }, true],
    [{ kind: "tooManyAttempts", token: T, message: WAIT }, true],
    [{ kind: "incomplete", token: T }, false],
  ])("%p → %p", (outcome, expected) => {
    expect(forgetsToken(outcome)).toBe(expected);
  });
});
