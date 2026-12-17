import { act, renderHook } from "@testing-library/react-native";
import { RESEND_COOLDOWN_SECONDS, resendAgainText, useResendCooldown } from "./use-resend-cooldown";

// Fake timers of this file only: the hook is tested without the router (`render-with-auth`).
beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

const pass = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

/** The timers left once React's own zero-delay work has run. */
const settledTimerCount = async () => {
  await pass(0);
  return jest.getTimerCount();
};

describe("useResendCooldown", () => {
  it("waits a minute", () => {
    expect(RESEND_COOLDOWN_SECONDS).toBe(60);
  });

  it("starts off", async () => {
    const { result } = await renderHook(() => useResendCooldown());
    expect(result.current.coolingDown).toBe(false);
    expect(result.current.isCoolingDown()).toBe(false);
  });

  it("start: the ref is on in the same act, before any re-render; the state after it", async () => {
    const { result } = await renderHook(() => useResendCooldown());
    let inTheSameCycle: boolean | null = null;
    let renderedThen: boolean | null = null;
    await act(async () => {
      result.current.start();
      inTheSameCycle = result.current.isCoolingDown();
      renderedThen = result.current.coolingDown;
    });
    expect(inTheSameCycle).toBe(true);
    expect(renderedThen).toBe(false);
    expect(result.current.coolingDown).toBe(true);
  });

  it("stays on for 59.999 s and goes off at 60 s", async () => {
    const { result } = await renderHook(() => useResendCooldown());
    await act(async () => result.current.start());
    await pass(59_999);
    expect(result.current.coolingDown).toBe(true);
    expect(result.current.isCoolingDown()).toBe(true);
    await pass(1);
    expect(result.current.coolingDown).toBe(false);
    expect(result.current.isCoolingDown()).toBe(false);
  });

  it("start in the middle restarts the 60 s", async () => {
    const { result } = await renderHook(() => useResendCooldown());
    await act(async () => result.current.start());
    await pass(30_000);
    await act(async () => result.current.start());
    await pass(59_999);
    expect(result.current.coolingDown).toBe(true);
    await pass(1);
    expect(result.current.coolingDown).toBe(false);
  });

  it("unmounting during the wait leaves no timer alive", async () => {
    const { result, unmount } = await renderHook(() => useResendCooldown());
    const before = await settledTimerCount();
    await act(async () => result.current.start());
    expect(await settledTimerCount()).toBe(before + 1);
    await unmount();
    expect(await settledTimerCount()).toBe(before);
  });

  it("start after unmount (a request answered after the screen left) creates no timer", async () => {
    const { result, unmount } = await renderHook(() => useResendCooldown());
    const { start } = result.current;
    await unmount();
    const before = await settledTimerCount();
    start();
    expect(await settledTimerCount()).toBe(before);
  });
});

describe("resendAgainText", () => {
  it.each([
    [true, "Você pode pedir de novo em 1 minuto."],
    [false, "Não chegou? Você pode pedir de novo."],
  ])("cooling down %p", (coolingDown, expected) => {
    expect(resendAgainText(coolingDown)).toBe(expected);
  });
});
