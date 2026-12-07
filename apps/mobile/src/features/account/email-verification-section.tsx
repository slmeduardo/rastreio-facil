import { VERIFY_EMAIL_ACTION_LABEL } from "@rastreio/shared";
import { useState } from "react";
import { Text, View } from "react-native";
import * as authApi from "@/api/auth-api";
import { messageForSignedInAction, SIGNED_IN_ACTION_FAILED } from "@/api/error-messages";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "@/features/auth/auth-context";
import { resendAgainText, useResendCooldown } from "@/hooks/use-resend-cooldown";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";

/**
 * The notice after a `202`. The account is the signed-in one, so it never says "if there is an
 * account". The last sentence changes when the wait ends, so a second send is announced again.
 */
export function verificationSentMessage(email: string, coolingDown: boolean): string {
  return `Enviamos um link para ${email}. Abra o link e toque em '${VERIFY_EMAIL_ACTION_LABEL}'. Confira também a caixa de spam. ${resendAgainText(coolingDown)}`;
}

/**
 * The driver's email still to confirm (plan 0017; rules 3, 4.5 and 11): asks for the link, then
 * waits a minute before the next request (the API also limits, 3 per hour). Mounted only while the
 * email is pending: once the re-read brings `emailVerified`, it unmounts with its state. The wait
 * is about the one possible email, the account's: another account remounts the signed-in area.
 */
export function EmailVerificationSection({ email }: { email: string }) {
  const { api, accountScope, requestRefresh } = useAuth();
  const submit = useSubmit<undefined>();
  const cooldown = useResendCooldown();
  const [sent, setSent] = useState(false);
  // The account scope was aborted by a new token of the same account during the request.
  const [interrupted, setInterrupted] = useState(false);

  async function send(): Promise<void> {
    // The button off is not enough: a tap in the same render cycle calls this directly.
    if (cooldown.isCoolingDown()) {
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    setInterrupted(false);
    const result = await submit.submit(() => authApi.requestEmailVerification(api, scope));
    if (result === null) {
      return; // already sending or cooling down after an error
    }
    if (scope.signal.aborted) {
      // Another account: the signed-in area starts over, nothing of this one is drawn. The same
      // account (a new token from another tab, or adopted after a `401`) keeps this screen: say
      // so, whatever the order of the answer and the token change.
      if (accountScope()?.userId === scope.userId) {
        setInterrupted(true);
      }
      return;
    }
    if (result.ok) {
      setSent(true);
      cooldown.start();
      // An account already verified gets a `202` without an email: the re-read corrects the screen.
      requestRefresh();
    }
  }

  // One alert: the interruption, else the error of the last send, else the notice of the last `202`.
  const errorText = interrupted
    ? SIGNED_IN_ACTION_FAILED
    : submit.error === null
      ? null
      : messageForSignedInAction(submit.error);
  const notice = sent ? verificationSentMessage(email, cooldown.coolingDown) : null;

  return (
    <View style={{ gap: spacing.md }}>
      <Text style={[type.body, { color: colors.label }]}>
        E-mail não confirmado. Você precisa confirmar o e-mail para sacar o prêmio.
      </Text>
      <FormAlert message={errorText ?? notice} tone={errorText === null ? "info" : "error"} />
      <SubmitButton
        label={sent ? "Enviar de novo" : "Enviar link de confirmação"}
        busyLabel="Enviando…"
        busy={submit.busy}
        disabled={submit.coolingDown || cooldown.coolingDown}
        onPress={() => void send()}
      />
    </View>
  );
}
