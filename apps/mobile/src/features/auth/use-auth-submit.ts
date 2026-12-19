import type { AuthResponse } from "@rastreio/shared";
import { useCallback, useState } from "react";
import type { ApiResult, ClientError } from "@/api/client";
import { useSubmit } from "@/hooks/use-submit";
import { useAuth } from "./auth-context";

export const STORE_FAILED = "Não foi possível guardar a sessão neste aparelho. Tente de novo.";

export type AuthSubmitOutcome =
  | { kind: "skipped" } // already sending or cooling down
  | { kind: "signedIn" } // the guard leaves the screen
  | { kind: "storeFailed" } // account/session valid on the API, not written here
  | { kind: "failed"; error: ClientError };

export type AuthSubmitOptions = {
  /** Runs with the accepted response, just before the session is stored. */
  beforeSignIn?: (response: AuthResponse) => void;
};

export type AuthSubmit = {
  submitAndSignIn(
    request: () => Promise<ApiResult<AuthResponse>>,
    options?: AuthSubmitOptions,
  ): Promise<AuthSubmitOutcome>;
  busy: boolean;
  coolingDown: boolean;
  /** Whole seconds left in the wait after a `429`/`503` (0 when not cooling down). */
  cooldownRemaining: number;
  error: ClientError | null;
  clearError(): void;
  /** The last submit got a session the device could not write; cleared when the next one starts. */
  storeFailed: boolean;
};

/**
 * The submit of the forms answered with `AuthResponse` (login, signup, the new password of plan
 * 0015): one request at a time (`useSubmit`), and the session is written inside the submit, so the
 * button stays busy until it is stored (deviation 4 of plan 0010). The screen keeps its own field
 * texts for `invalid_body`.
 */
export function useAuthSubmit(): AuthSubmit {
  const { signIn } = useAuth();
  const { submit, busy, coolingDown, cooldownRemaining, error, clearError } =
    useSubmit<AuthResponse>();
  const [storeFailed, setStoreFailed] = useState(false);

  const submitAndSignIn = useCallback(
    async (
      request: () => Promise<ApiResult<AuthResponse>>,
      options?: AuthSubmitOptions,
    ): Promise<AuthSubmitOutcome> => {
      let signInFailed = false;
      const result = await submit(async () => {
        // Inside the action: an ignored submit (busy or cooling down) keeps the current text.
        setStoreFailed(false);
        const response = await request();
        if (response.ok) {
          options?.beforeSignIn?.(response.data);
          signInFailed = !(await signIn(response.data)).ok;
        }
        return response;
      });
      if (result === null) {
        return { kind: "skipped" };
      }
      if (!result.ok) {
        return { kind: "failed", error: result.error };
      }
      if (signInFailed) {
        setStoreFailed(true);
        return { kind: "storeFailed" };
      }
      return { kind: "signedIn" };
    },
    [submit, signIn],
  );

  return { submitAndSignIn, busy, coolingDown, cooldownRemaining, error, clearError, storeFailed };
}
