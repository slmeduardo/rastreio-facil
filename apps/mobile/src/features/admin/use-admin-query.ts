import { useCallback, useEffect, useState } from "react";
import type { ApiClient, ApiResult, ClientError } from "@/api/client";
import { useAdmin } from "./admin-session";

export type AdminQuery<T> = {
  data: T | null;
  error: ClientError | null;
  reload(): void;
  replace(data: T): void;
};

/** A read of the support panel, run when the screen mounts and whenever `reload` asks. */
export function useAdminQuery<T>(
  request: (api: ApiClient, token: string) => Promise<ApiResult<T>>,
): AdminQuery<T> {
  const { api, session } = useAdmin();
  const token = session?.token ?? null;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ClientError | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    void round; // `reload()` starts over
    if (token === null) {
      return;
    }
    let active = true;
    void request(api, token).then((result) => {
      if (!active) {
        return;
      }
      if (result.ok) {
        setData(result.data);
        setError(null);
      } else {
        setError(result.error);
      }
    });
    return () => {
      active = false;
    };
  }, [api, token, request, round]);

  const reload = useCallback(() => setRound((current) => current + 1), []);
  const replace = useCallback((next: T) => {
    setData(next);
    setError(null);
  }, []);
  return { data, error, reload, replace };
}
