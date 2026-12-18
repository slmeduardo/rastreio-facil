import { act, renderHook } from "@testing-library/react-native";
import type { ApiResult } from "@/api/client";
import { captureAppState } from "@/test/app-state";
import { useSubmit } from "./use-submit";

// Fake timers of this file only: the hook is tested without the router (`render-with-auth`).
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date("2026-12-18T12:00:00Z"));
});

afterEach(() => {
  jest.useRealTimers();
});

const pass = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

/** The timers left once React's own zero-delay work has run. */
const settledTimerCount = async () => {
  await pass(0);
  return jest.getTimerCount();
};

function rateLimited(seconds: number | null): ApiResult<undefined> {
  return {
    ok: false,
    error: {
      kind: "api",
      status: 429,
      error: { code: "too_many_attempts" },
      retryAfterSeconds: seconds,
    },
  };
}

async function startCooldown(seconds: number | null) {
  const hook = await renderHook(() => useSubmit<undefined>());
  await act(async () => {
    await hook.result.current.submit(() => Promise.resolve(rateLimited(seconds)));
  });
  return hook;
}

describe("useSubmit: cooldown by the real clock", () => {
  it("starts cooling down with the whole wait in seconds", async () => {
    const { result } = await startCooldown(300);
    expect(result.current.coolingDown).toBe(true);
    expect(result.current.cooldownRemaining).toBe(300);
    expect(result.current.error).not.toBeNull();
  });

  it("a 5-minute clock jump without ticks ends the wait on the next tick", async () => {
    const { result } = await startCooldown(300);
    await act(async () => {
      jest.setSystemTime(Date.now() + 300_000);
    });
    await pass(1000);
    expect(result.current.coolingDown).toBe(false);
    expect(result.current.cooldownRemaining).toBe(0);
    expect(result.current.error).toBeNull();
    let ran = false;
    await act(async () => {
      const outcome = await result.current.submit(() => {
        ran = true;
        return Promise.resolve({ ok: true, data: undefined });
      });
      expect(outcome).toEqual({ ok: true, data: undefined });
    });
    expect(ran).toBe(true);
  });

  it("the wait ends exactly at the deadline", async () => {
    const { result } = await startCooldown(5);
    await pass(4_999);
    expect(result.current.coolingDown).toBe(true);
    expect(result.current.cooldownRemaining).toBe(1);
    await pass(1);
    expect(result.current.coolingDown).toBe(false);
    expect(result.current.cooldownRemaining).toBe(0);
    expect(result.current.error).toBeNull();
  });

  it("coming back to the foreground recomputes the wait without waiting for a tick", async () => {
    const appState = captureAppState();
    const { result } = await startCooldown(300);
    await act(async () => {
      jest.setSystemTime(Date.now() + 300_000);
    });
    await act(async () => {
      appState.emit("active");
    });
    expect(result.current.coolingDown).toBe(false);
    expect(result.current.cooldownRemaining).toBe(0);
    expect(result.current.error).toBeNull();
  });

  it("unmounting during the wait leaves no timer alive", async () => {
    const { result, unmount } = await renderHook(() => useSubmit<undefined>());
    const before = await settledTimerCount();
    await act(async () => {
      await result.current.submit(() => Promise.resolve(rateLimited(300)));
    });
    expect(await settledTimerCount()).toBe(before + 1);
    await unmount();
    expect(await settledTimerCount()).toBe(before);
  });
});
