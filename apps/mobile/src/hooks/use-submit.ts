import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import type { ApiResult, ClientError } from "@/api/client";

/** `429` without `Retry-After`: the button stays off for a minute (plan 0010, Em aberto 3). */
export const DEFAULT_429_SECONDS = 60;

export type Submit<T> = {
  /** Runs the action unless a submit is running or cooling down; `null` when ignored. */
  submit(action: () => Promise<ApiResult<T>>): Promise<ApiResult<T> | null>;
  busy: boolean;
  /** After a `429`/`503`, until the `Retry-After` wait ends. */
  coolingDown: boolean;
  /** Whole seconds left in the wait (0 when not cooling down), for screens that count down. */
  cooldownRemaining: number;
  error: ClientError | null;
  clearError(): void;
};

function cooldownSeconds(error: ClientError): number | null {
  if (error.kind !== "api") {
    return null;
  }
  if (error.status === 429) {
    return error.retryAfterSeconds ?? DEFAULT_429_SECONDS;
  }
  if (error.status === 503) {
    return Math.max(error.retryAfterSeconds ?? 1, 1);
  }
  return null;
}

/**
 * One submit at a time, and no retry of any kind (rule 11; finding 2 of plan 0004: retrying in a
 * shift change spends the attempts of everyone on the same IP). The screen turns `error` into text
 * with `messageForError`.
 *
 * The wait is measured by the real clock (`deadline = Date.now() + seconds * 1000`), not by ticks:
 * a hidden tab or a backgrounded app delays timers, so each tick and each return to the foreground
 * recompute what is left and arm the timer for at most one second. `cooldownRemaining` is read from
 * the deadline at render time, so a screen that does not ask for the countdown does not re-render
 * every second.
 */
export function useSubmit<T>(): Submit<T> {
  const [busy, setBusy] = useState(false);
  const [coolingDown, setCoolingDown] = useState(false);
  const [error, setError] = useState<ClientError | null>(null);
  // A ref, not only state: a second tap in the same render cycle is already blocked.
  const locked = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadline = useRef<number | null>(null);
  const clearsError = useRef(false);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const runCooldown = useCallback(function runCooldownTick(): void {
    if (!mounted.current || deadline.current === null) {
      return;
    }
    const msLeft = deadline.current - Date.now();
    if (msLeft <= 0) {
      deadline.current = null;
      timer.current = null;
      locked.current = false;
      setCoolingDown(false);
      // "em 12 minutos" would be stale once the button is back; the 503 text stays to be read.
      if (clearsError.current) {
        clearsError.current = false;
        setError(null);
      }
      return;
    }
    timer.current = setTimeout(runCooldownTick, Math.min(msLeft, 1000));
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopTimer();
    };
  }, [stopTimer]);

  // A hidden tab or a backgrounded app throttles timers: on coming back, recompute from the clock.
  useEffect(() => {
    if (!coolingDown) {
      return;
    }
    const resync = () => {
      if (deadline.current === null) {
        return;
      }
      stopTimer();
      runCooldown();
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        resync();
      }
    });
    let onVisibilityChange: (() => void) | null = null;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          resync();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    return () => {
      subscription.remove();
      if (onVisibilityChange !== null) {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [coolingDown, runCooldown, stopTimer]);

  const submit = useCallback(
    async (action: () => Promise<ApiResult<T>>): Promise<ApiResult<T> | null> => {
      if (locked.current) {
        return null;
      }
      locked.current = true;
      setBusy(true);
      setError(null);
      let result: ApiResult<T>;
      try {
        result = await action();
      } catch (thrown) {
        // The API client never rejects; an action that does must not lock the form for good.
        locked.current = false;
        if (mounted.current) {
          setBusy(false);
        }
        throw thrown;
      }
      // The login screen unmounts once the sign-in moves the guard: nothing to update then.
      if (!mounted.current) {
        return result;
      }
      setBusy(false);
      if (result.ok) {
        locked.current = false;
        return result;
      }
      setError(result.error);
      const seconds = cooldownSeconds(result.error);
      if (seconds === null) {
        locked.current = false;
        return result;
      }
      clearsError.current = result.error.kind === "api" && result.error.status === 429;
      stopTimer();
      deadline.current = Date.now() + seconds * 1000;
      setCoolingDown(true);
      runCooldown();
      return result;
    },
    [runCooldown, stopTimer],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    submit,
    busy,
    coolingDown,
    get cooldownRemaining(): number {
      if (deadline.current === null) {
        return 0;
      }
      return Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000));
    },
    error,
    clearError,
  };
}
