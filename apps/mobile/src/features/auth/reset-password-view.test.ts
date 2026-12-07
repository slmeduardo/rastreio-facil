import type { LinkToken } from "@/links/use-link-token";
import { isResetFinal, resetPasswordView } from "./reset-password-view";

// The precedence lives in `linkView` (link-view.test.ts) and `useLinkOutcome`; here, what the new
// password adds on top of it.

const T = "t".repeat(43);
const SAME: LinkToken = { kind: "ready", token: T };

describe("resetPasswordView", () => {
  it.each([
    ["signed in: the email masked", "ana@example.com", "a…@example.com"],
    ["signed out: no email", null, null],
  ])("ready, %s, and replaced passed on", (_name, signedInEmail, signedInAs) => {
    expect(resetPasswordView({ link: SAME, replaced: true, outcome: null, signedInEmail })).toEqual(
      { kind: "ready", token: T, signedInAs, replaced: true },
    );
  });

  it.each(["signedIn", "storeFailed"] as const)("%s is final, whatever the link", (kind) => {
    expect(isResetFinal({ kind })).toBe(true);
    expect(
      resetPasswordView({
        link: { kind: "ready", token: "o".repeat(43) },
        replaced: false,
        outcome: { kind },
        signedInEmail: "ana@example.com",
      }),
    ).toEqual({ kind });
  });

  it("a link outcome is not final", () => {
    expect(isResetFinal({ kind: "invalid", token: T })).toBe(false);
  });
});
