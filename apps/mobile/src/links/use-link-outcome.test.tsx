import { RESET_PASSWORD_PATH } from "@rastreio/shared";
import { act, renderHook } from "@testing-library/react-native";
import { captureLink } from "@/test/link-capture";
import { linkTokens } from "./link-token";
import type { LinkOutcome } from "./link-view";
import { useLinkOutcome } from "./use-link-outcome";
import { useLinkToken } from "./use-link-token";

const T = "t".repeat(43);
const OTHER = "o".repeat(43);

type Done = { kind: "done" };
const isDone = (outcome: LinkOutcome | Done): outcome is Done => outcome.kind === "done";

/** The hook with the link of the path, recording what each render saw. */
async function mount() {
  const renders: { outcome: string | null; link: string }[] = [];
  const hook = await renderHook(() => {
    const result = useLinkOutcome<Done>(RESET_PASSWORD_PATH, isDone);
    const { link } = useLinkToken(RESET_PASSWORD_PATH);
    renders.push({ outcome: result.outcome?.kind ?? null, link: link.kind });
    return result;
  });
  return { ...hook, renders };
}

describe("useLinkOutcome", () => {
  it("a final outcome is never replaced by a later one", async () => {
    await captureLink(RESET_PASSWORD_PATH, T);
    const { result } = await mount();
    await act(async () => result.current.report({ kind: "done" }, T));
    await act(async () => result.current.report({ kind: "invalid", token: T }, T));
    expect(result.current.outcome).toEqual({ kind: "done" });
  });

  it("a link outcome is replaced by the next one", async () => {
    await captureLink(RESET_PASSWORD_PATH, T);
    const { result } = await mount();
    await act(async () => result.current.report({ kind: "incomplete", token: T }, T));
    await act(async () => result.current.report({ kind: "done" }, T));
    expect(result.current.outcome).toEqual({ kind: "done" });
  });

  it.each<[string, LinkOutcome | Done]>([
    ["done", { kind: "done" }],
    ["invalid", { kind: "invalid", token: T }],
    ["tooManyAttempts", { kind: "tooManyAttempts", token: T, message: "espera" }],
  ])(
    "%s: stores the outcome and forgets the token; never a render with neither",
    async (_name, next) => {
      await captureLink(RESET_PASSWORD_PATH, T);
      const { result, renders } = await mount();
      await act(async () => result.current.report(next, T));
      expect(linkTokens.get(RESET_PASSWORD_PATH)).toBeNull();
      expect(result.current.outcome).toEqual(next);
      expect(renders).not.toContainEqual({ outcome: null, link: "none" });
    },
  );

  it("a stale link outcome never replaces a stored one: the new link's 429 stays over T's invalid", async () => {
    await captureLink(RESET_PASSWORD_PATH, T);
    const { result } = await mount();
    await captureLink(RESET_PASSWORD_PATH, OTHER);
    const wait: LinkOutcome = { kind: "tooManyAttempts", token: OTHER, message: "espera" };
    await act(async () => result.current.report(wait, OTHER));
    await act(async () => result.current.report({ kind: "invalid", token: T }, T));
    expect(result.current.outcome).toEqual(wait);
  });

  it("a stale link outcome is still stored when nothing is (the view leaves it out)", async () => {
    await captureLink(RESET_PASSWORD_PATH, T);
    const { result } = await mount();
    await captureLink(RESET_PASSWORD_PATH, OTHER);
    await act(async () => result.current.report({ kind: "invalid", token: T }, T));
    expect(result.current.outcome).toEqual({ kind: "invalid", token: T });
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBe(OTHER);
  });

  it("incomplete keeps the token", async () => {
    await captureLink(RESET_PASSWORD_PATH, T);
    const { result } = await mount();
    await act(async () => result.current.report({ kind: "incomplete", token: T }, T));
    expect(result.current.outcome).toEqual({ kind: "incomplete", token: T });
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBe(T);
  });

  it("forgets only the token that is still the path's: a newer link stays", async () => {
    await captureLink(RESET_PASSWORD_PATH, T);
    const { result } = await mount();
    await captureLink(RESET_PASSWORD_PATH, OTHER);
    await act(async () => result.current.report({ kind: "invalid", token: T }, T));
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBe(OTHER);
  });
});
