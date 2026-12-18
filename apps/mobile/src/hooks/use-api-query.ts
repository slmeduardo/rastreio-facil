import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import type { ApiClient, ApiResult, ClientError, RequestScope } from "@/api/client";
import { useAuth } from "@/features/auth/auth-context";

export type ApiQuery<T> = {
  data: T | null;
  error: ClientError | null;
  reload(): void;
  /** Adopts an answer already returned by an action (e.g. the wallet after a withdrawal). */
  replace(data: T): void;
};

/**
 * A read of the signed-in account, made when the screen gets the focus. While `pollMs` returns a
 * number for the last data, it is read again after that long, also after a failed read.
 * `request` and `pollMs` must be stable.
 */
export function useApiQuery<T>(
  request: (api: ApiClient, scope: RequestScope) => Promise<ApiResult<T>>,
  pollMs?: (data: T) => number | null,
): ApiQuery<T> {
  const { api, accountScope } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ClientError | null>(null);
  const [round, setRound] = useState(0);
  const last = useRef<T | null>(null);

  useFocusEffect(
    useCallback(() => {
      void round; // `reload()` starts over
      let active = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      async function read(): Promise<void> {
        const scope = accountScope();
        if (scope === null) {
          return;
        }
        const result = await request(api, scope);
        if (!active) {
          return;
        }
        if (result.ok) {
          last.current = result.data;
          setData(result.data);
          setError(null);
        } else {
          setError(result.error);
        }
        const wait = last.current === null ? null : (pollMs?.(last.current) ?? null);
        if (wait !== null) {
          timer = setTimeout(() => void read(), wait);
        }
      }
      void read();
      return () => {
        active = false;
        clearTimeout(timer);
      };
    }, [api, accountScope, request, pollMs, round]),
  );

  const reload = useCallback(() => setRound((current) => current + 1), []);
  const replace = useCallback((next: T) => {
    last.current = next;
    setData(next);
    setError(null);
  }, []);
  return { data, error, reload, replace };
}
