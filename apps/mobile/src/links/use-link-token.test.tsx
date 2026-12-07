import { RESET_PASSWORD_PATH, VERIFY_EMAIL_PATH } from "@rastreio/shared";
import { act, renderHook } from "@testing-library/react-native";
import { Fragment, type ReactNode, StrictMode } from "react";
import { createLinkTokenStore, type LinkTokenStore } from "./link-token";
import { classifyLinkToken, forgetIfCurrent, useLinkToken } from "./use-link-token";

/** Same shape as the API tokens: 43 characters of base64url. */
const X = `${"x".repeat(21)}-_${"X".repeat(20)}`;
const Y = "y".repeat(43);

/** Puts `token` in the store as a link opened at `path` does. */
async function open(store: LinkTokenStore, token: string, path = RESET_PASSWORD_PATH) {
  await act(async () => {
    store.capture({
      location: { pathname: path, hash: `#token=${token}` },
      history: { replaceState: () => {} },
    });
  });
}

async function forget(store: LinkTokenStore) {
  await act(async () => {
    store.forget(RESET_PASSWORD_PATH);
  });
}

describe("classifyLinkToken", () => {
  it.each([
    ["no token", null, { kind: "none" }],
    ["43 valid characters", X, { kind: "ready", token: X }],
    ["42 characters", X.slice(1), { kind: "malformed", raw: X.slice(1) }],
    ["a raw broken percent-encoding", "%E0%A4%A", { kind: "malformed", raw: "%E0%A4%A" }],
    ["a space", `${X.slice(1)} `, { kind: "malformed", raw: `${X.slice(1)} ` }],
  ])("%s", (_name, raw, expected) => {
    expect(classifyLinkToken(raw)).toEqual(expected);
  });
});

const WRAPPERS: [string, (props: { children: ReactNode }) => ReactNode][] = [
  ["no wrapper", ({ children }) => <Fragment>{children}</Fragment>],
  ["StrictMode", ({ children }) => <StrictMode>{children}</StrictMode>],
];

describe.each(WRAPPERS)("useLinkToken (%s)", (_name, wrapper) => {
  function mount(store: LinkTokenStore) {
    return renderHook(() => useLinkToken(RESET_PASSWORD_PATH, store), { wrapper });
  }

  it("no token → none, not replaced", async () => {
    const { result } = await mount(createLinkTokenStore());
    expect(result.current).toEqual({ link: { kind: "none" }, replaced: false });
  });

  it("the first token after none is ready, not a replacement", async () => {
    const store = createLinkTokenStore();
    const { result } = await mount(store);
    await open(store, X);
    expect(result.current).toEqual({ link: { kind: "ready", token: X }, replaced: false });
  });

  it("reads only its own path", async () => {
    const store = createLinkTokenStore();
    const { result } = await mount(store);
    await open(store, X, VERIFY_EMAIL_PATH);
    expect(result.current.link).toEqual({ kind: "none" });
  });

  it("the same token again after a forget (the link opened again) is not a replacement", async () => {
    const store = createLinkTokenStore();
    const { result } = await mount(store);
    await open(store, X);
    await forget(store);
    expect(result.current).toEqual({ link: { kind: "none" }, replaced: false });
    await open(store, X);
    expect(result.current).toEqual({ link: { kind: "ready", token: X }, replaced: false });
  });

  it("another token is a replacement, until unmount; a new mount starts at false", async () => {
    const store = createLinkTokenStore();
    const { result, unmount } = await mount(store);
    await open(store, X);
    await open(store, Y);
    expect(result.current).toEqual({ link: { kind: "ready", token: Y }, replaced: true });
    await forget(store);
    expect(result.current).toEqual({ link: { kind: "none" }, replaced: true });
    await unmount();
    await open(store, Y);
    const next = await mount(store);
    expect(next.result.current).toEqual({ link: { kind: "ready", token: Y }, replaced: false });
  });

  it("a cut link after a token is a replacement too", async () => {
    const store = createLinkTokenStore();
    const { result } = await mount(store);
    await open(store, X);
    await open(store, X.slice(1));
    expect(result.current).toEqual({
      link: { kind: "malformed", raw: X.slice(1) },
      replaced: true,
    });
  });
});

describe("forgetIfCurrent", () => {
  it("forgets when the path still holds the token", async () => {
    const store = createLinkTokenStore();
    await open(store, X);
    forgetIfCurrent(store, RESET_PASSWORD_PATH, X);
    expect(store.get(RESET_PASSWORD_PATH)).toBeNull();
  });

  it("keeps a newer token", async () => {
    const store = createLinkTokenStore();
    await open(store, Y);
    forgetIfCurrent(store, RESET_PASSWORD_PATH, X);
    expect(store.get(RESET_PASSWORD_PATH)).toBe(Y);
  });
});
