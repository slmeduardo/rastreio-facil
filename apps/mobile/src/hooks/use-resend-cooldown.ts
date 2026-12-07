import { useCallback, useEffect, useRef, useState } from "react";
import { formatRetryAfter } from "@/api/retry-after";

/** The wait after a request that went out (`202`), before the same email can be asked again. */
export const RESEND_COOLDOWN_SECONDS = 60;

/**
 * The last sentence of a "sent" notice (plan 0017): it changes when the wait ends, so a second send
 * is announced again.
 */
export function resendAgainText(coolingDown: boolean): string {
  return coolingDown
    ? `Você pode pedir de novo ${formatRetryAfter(RESEND_COOLDOWN_SECONDS)}.`
    : "Não chegou? Você pode pedir de novo.";
}

export type ResendCooldown = {
  /** For the render (button off, the notice text). */
  coolingDown: boolean;
  /** For the submit handler: a ref, so a submit in the same render cycle is already blocked. */
  isCoolingDown(): boolean;
  /** Starts (or restarts) the wait. */
  start(): void;
};

/**
 * The wait after a success (plan 0016; rule 11: no request that only spends the quota). Apart from
 * `useSubmit`, which turns the button off after an error: the screen decides which email the wait
 * is about. No countdown on the screen, like the `429`.
 */
export function useResendCooldown(seconds: number = RESEND_COOLDOWN_SECONDS): ResendCooldown {
  const [coolingDown, setCoolingDown] = useState(false);
  const active = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const mounted = useRef(true);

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

  const start = useCallback(() => {
    // A request answered after the screen left: no timer is left alive.
    if (!mounted.current) {
      return;
    }
    if (timer.current !== null) {
      clearTimeout(timer.current);
    }
    active.current = true;
    setCoolingDown(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      active.current = false;
      setCoolingDown(false);
    }, seconds * 1000);
  }, [seconds]);

  const isCoolingDown = useCallback(() => active.current, []);

  return { coolingDown, isCoolingDown, start };
}
