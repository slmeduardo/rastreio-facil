import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiResult, ClientError } from "@/api/client";

/** `429` without `Retry-After`: the button stays off for a minute (plan 0010, Em aberto 3). */
const DEFAULT_429_SECONDS = 60;

export type Submit<T> = {
  /** Runs the action unless a submit is running or cooling down; `null` when ignored. */
  submit(action: () => Promise<ApiResult<T>>): Promise<ApiResult<T> | null>;
  busy: boolean;
  /** After a `429`/`503`, until the `Retry-After` wait ends. */
  coolingDown: boolean;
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
 */
export function useSubmit<T>(): Submit<T> {
  const [busy, setBusy] = useState(false);
  const [coolingDown, setCoolingDown] = useState(false);
  const [error, setError] = useState<ClientError | null>(null);
  // A ref, not only state: a second tap in the same render cycle is already blocked.
  const locked = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, []);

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
      const clearsError = result.error.kind === "api" && result.error.status === 429;
      setCoolingDown(true);
      timer.current = setTimeout(() => {
        timer.current = null;
        locked.current = false;
        setCoolingDown(false);
        // "em 12 minutos" would be stale once the button is back; the 503 text stays to be read.
        if (clearsError) {
          setError(null);
        }
      }, seconds * 1000);
      return result;
    },
    [],
  );

  const clearError = useCallback(() => setError(null), []);

  return { submit, busy, coolingDown, error, clearError };
}
