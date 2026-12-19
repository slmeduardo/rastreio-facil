import { createContext, useContext } from "react";

/**
 * True while the signed-in area is showing the /delete-account screen it opened after a login
 * with `?next=delete-account` (part 19). In that flow the home is below it, so the header's back
 * goes back to the home instead of to Conta.
 */
export const LoginNextLandingContext = createContext(false);

export function useLoginNextLanding(): boolean {
  return useContext(LoginNextLandingContext);
}
