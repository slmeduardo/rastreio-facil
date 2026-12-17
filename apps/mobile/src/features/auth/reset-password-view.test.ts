import type { LinkToken } from "@/links/use-link-token";
import {
  type ResetOutcome,
  type ResetPasswordView,
  resetPasswordView,
} from "./reset-password-view";

const T = "t".repeat(43);
const OTHER = "o".repeat(43);
const WAIT =
  "Link inválido ou muitas tentativas. Tente de novo em 12 minutos ou peça um link novo.";

const LINKS: Record<"none" | "same" | "other" | "malformed", LinkToken> = {
  none: { kind: "none" },
  same: { kind: "ready", token: T },
  other: { kind: "ready", token: OTHER },
  malformed: { kind: "malformed", raw: "cortado" },
};

const OUTCOMES: Record<string, ResetOutcome | null> = {
  null: null,
  invalid: { kind: "invalid", token: T },
  incomplete: { kind: "incomplete", token: T },
  storeFailed: { kind: "storeFailed" },
  signedIn: { kind: "signedIn" },
  tooManyAttempts: { kind: "tooManyAttempts", token: T, message: WAIT },
};

const form = (token: string): ResetPasswordView => ({
  kind: "form",
  token,
  signedInAs: null,
  replaced: false,
});

// The whole precedence table (testability 3): outcome × link, each result written out.
const TABLE: [keyof typeof OUTCOMES, keyof typeof LINKS, ResetPasswordView][] = [
  ["null", "none", { kind: "noLink" }],
  ["null", "same", form(T)],
  ["null", "other", form(OTHER)],
  ["null", "malformed", { kind: "incomplete" }],
  ["invalid", "none", { kind: "invalid", message: null }],
  ["invalid", "same", { kind: "invalid", message: null }],
  ["invalid", "other", form(OTHER)],
  ["invalid", "malformed", { kind: "incomplete" }],
  ["incomplete", "none", { kind: "incomplete" }],
  ["incomplete", "same", { kind: "incomplete" }],
  ["incomplete", "other", form(OTHER)],
  ["incomplete", "malformed", { kind: "incomplete" }],
  ["storeFailed", "none", { kind: "storeFailed" }],
  ["storeFailed", "same", { kind: "storeFailed" }],
  ["storeFailed", "other", { kind: "storeFailed" }],
  ["storeFailed", "malformed", { kind: "storeFailed" }],
  ["signedIn", "none", { kind: "done" }],
  ["signedIn", "same", { kind: "done" }],
  ["signedIn", "other", { kind: "done" }],
  ["signedIn", "malformed", { kind: "done" }],
  ["tooManyAttempts", "none", { kind: "invalid", message: WAIT }],
  ["tooManyAttempts", "same", { kind: "invalid", message: WAIT }],
  ["tooManyAttempts", "other", form(OTHER)],
  ["tooManyAttempts", "malformed", { kind: "incomplete" }],
];

describe("resetPasswordView", () => {
  it.each(TABLE)("outcome %s, link %s", (outcome, link, expected) => {
    expect(
      resetPasswordView({
        link: LINKS[link],
        replaced: false,
        outcome: OUTCOMES[outcome] ?? null,
        signedInEmail: null,
      }),
    ).toEqual(expected);
  });

  it("the form masks the signed-in email and passes replaced on", () => {
    expect(
      resetPasswordView({
        link: LINKS.same,
        replaced: true,
        outcome: null,
        signedInEmail: "ana@example.com",
      }),
    ).toEqual({ kind: "form", token: T, signedInAs: "a…@example.com", replaced: true });
  });
});
