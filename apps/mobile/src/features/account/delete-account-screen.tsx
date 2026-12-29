import {
  type AccountDeletionBlockingStatus,
  type AuthUser,
  accountDeletionRequestSchema,
  formatCents,
} from "@rastreio/shared";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, type TextInputInstance } from "react-native";
import * as authApi from "@/api/auth-api";
import type { ClientError } from "@/api/client";
import { ACTIVE_LOAD_TITLE, messageForSignedInAction } from "@/api/error-messages";
import {
  type FieldErrors,
  type FieldMessages,
  fieldErrorsFrom,
  fieldErrorsFromApi,
  withoutField,
} from "@/api/field-errors";
import { CheckboxField } from "@/components/checkbox-field";
import { FormAlert } from "@/components/form-alert";
import { FormScreen } from "@/components/form-screen";
import { LinkButton } from "@/components/link-button";
import { PasswordField } from "@/components/password-field";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useAuth } from "@/features/auth/auth-context";
import { loginFieldMessages } from "@/features/auth/login-field-messages";
import { useSubmit } from "@/hooks/use-submit";
import { colors, type } from "@/theme";
import { activeLoadMessage } from "./active-load-message";

/** Header title; on the web, the tab title. */
const TITLE = "Excluir conta";

/** What happens, said before the password field (rules 3 and 2.5; plan 0008, decision 10). */
export const DELETION_NOTICE_LINES: readonly string[] = [
  "Ao excluir a conta:",
  "Apagamos o seu nome, e-mail e senha, e você sai do Rastreio Fácil em todos os aparelhos.",
  "As cargas e os registros de pagamento ficam guardados pelo prazo da lei, ligados a um código interno, e não ao seu nome.",
  "Não dá para desfazer. O seu e-mail fica livre para criar uma conta nova.",
];

/** No answer, or one outside the contract: the account may be gone anyway (plan 0018, step 6). */
export const DELETION_UNCONFIRMED =
  "Não foi possível confirmar a exclusão. Se ela aconteceu, você recebe um e-mail e sai do app. Tente de novo.";

/** The shipper has credit; the driver, a wallet balance that must be withdrawn first. */
const balanceName = (role: AuthUser["role"]) => (role === "driver" ? "saldo" : "crédito");

/** What the shipper loses by deleting now (AC-03.9, ADR 0042). Drivers withdraw first. */
function creditNotice(cents: number): { title: string; message: string } {
  const value = formatCents(cents);
  return {
    title: `Você tem ${value} de crédito`,
    message:
      "Para receber de volta por Pix, fale com o suporte antes de excluir (o contato está nos Termos de uso). Se excluir sem pedir a devolução, você perde esse valor.",
  };
}

/** "dd/mm" in São Paulo time, as the API shows the reward release date. */
const SHORT_DATE = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
});

/** The driver's wallet refusal (`409 wallet_balance`): withdraw, or wait for the release. */
function walletBalanceText(refusal: {
  availableCents: number;
  pendingCents: number;
  releasesAt: string | null;
}): string {
  if (refusal.pendingCents === 0) {
    return `Você tem ${formatCents(refusal.availableCents)} na carteira. Saque tudo antes de excluir a conta.`;
  }
  const total = formatCents(refusal.availableCents + refusal.pendingCents);
  if (refusal.releasesAt === null) {
    return `Você tem ${total} a receber. Você poderá sacar e excluir a conta quando esse valor for liberado.`;
  }
  return `Você tem ${total} a receber. Você poderá sacar e excluir a conta a partir de ${SHORT_DATE.format(new Date(refusal.releasesAt))}.`;
}

type DeletionField = "password";

/** The login's password rules (empty → "Digite a senha."). */
const deletionFieldMessages: FieldMessages<DeletionField> = {
  password: loginFieldMessages.password,
};

/**
 * The general text of a failed deletion; `null` when the screen handles the failure itself:
 * `400 invalid_body` goes under the field, and the balance and active-load refusals get a notice.
 * A `401` is always the neutral text (`messageForSignedInAction`): the store decides the session.
 */
export function deletionErrorMessage(error: ClientError, role: AuthUser["role"]): string | null {
  switch (error.kind) {
    case "network":
    case "unexpected":
      return DELETION_UNCONFIRMED;
    case "api":
      if (
        error.error.code === "invalid_body" ||
        error.error.code === "balance_not_acknowledged" ||
        error.error.code === "wallet_balance"
      ) {
        return null;
      }
      if (error.error.code === "active_load") {
        return activeLoadMessage(role, error.error.loadStatus);
      }
      return messageForSignedInAction(error, { invalid_credentials: "Senha incorreta." });
    default: {
      const _exhaustive: never = error;
      return _exhaustive;
    }
  }
}

/**
 * Excluir conta (plan 0018; rules 3, 2.5, 11 and 13; AC-03.9): says what happens, then asks for
 * the password. A balance or credit refusal shows a notice with the value and a box to accept the
 * loss; an active load shows what to do and a way to the loads. The request carries the token of
 * the account the send started in and no signal: a token change never drops its `204`, and the
 * store checks the account after it (`endDeletedAccount`). Without an answer (timeout, a proxy's
 * `502`) the account is re-read, so a deleted one ends at once. The password lives only in this
 * screen's state and the request body. The guard navigates.
 */
export function DeleteAccountScreen() {
  const { state, api, accountScope, endDeletedAccount, requestRefresh } = useAuth();
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<DeletionField>>({});
  const submit = useSubmit<undefined>();
  // Set once the API says the shipper has credit to lose; the notice and box then stay.
  const [lostCents, setLostCents] = useState<number | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  // Set once the API says the driver's wallet must be emptied first (409 wallet_balance).
  const [walletRefusal, setWalletRefusal] = useState<{
    availableCents: number;
    pendingCents: number;
    releasesAt: string | null;
  } | null>(null);
  // Set once the API refuses because of an active load; the notice and the way to the loads stay.
  const [blockingStatus, setBlockingStatus] = useState<AccountDeletionBlockingStatus | null>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  // Returning from the closing withdrawal leaves the old refusal stale: deletion can be tried again.
  useFocusEffect(
    useCallback(() => {
      setWalletRefusal(null);
    }, []),
  );

  async function send(): Promise<void> {
    if (lostCents !== null && !acknowledged) {
      return; // the box is required before sending again with the loss accepted
    }
    const parsed = accountDeletionRequestSchema.safeParse({
      password,
      acknowledgeBalanceLoss: acknowledged || undefined,
    });
    if (!parsed.success) {
      // Checked on the device: spends no attempt of rule 11.
      setFieldErrors(fieldErrorsFrom(parsed.error.issues, deletionFieldMessages));
      passwordRef.current?.focus(); // the field reads its error in the hint
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    // The store's decision runs inside the action: "Excluindo…" stays until it ends, and it runs
    // even if this screen was left meanwhile.
    const result = await submit.submit(async () => {
      const answer = await authApi.deleteAccount(api, scope.token, parsed.data);
      if (answer.ok) {
        await endDeletedAccount({ token: scope.token, userId: scope.userId });
      } else if (answer.error.kind === "network" || answer.error.kind === "unexpected") {
        requestRefresh(); // a deleted account gets a 401 here and its session ends
      }
      return answer;
    });
    if (result === null || result.ok) {
      return; // already sending or cooling down; or deleted, and the guard leaves this screen
    }
    const failure = result.error;
    if (failure.kind === "api" && failure.error.code === "invalid_body") {
      setFieldErrors(fieldErrorsFromApi(failure.error.fields, deletionFieldMessages));
      passwordRef.current?.focus();
      return;
    }
    setFieldErrors({});
    if (failure.kind === "api" && failure.error.code === "balance_not_acknowledged") {
      setLostCents(failure.error.balanceCents);
      setAcknowledged(false);
      setWalletRefusal(null);
      setBlockingStatus(null);
    } else if (failure.kind === "api" && failure.error.code === "wallet_balance") {
      setWalletRefusal({
        availableCents: failure.error.availableCents,
        pendingCents: failure.error.pendingCents,
        releasesAt: failure.error.releasesAt,
      });
      setLostCents(null);
      setAcknowledged(false);
      setBlockingStatus(null);
    } else if (failure.kind === "api" && failure.error.code === "active_load") {
      setBlockingStatus(failure.error.loadStatus);
      setLostCents(null);
      setAcknowledged(false);
      setWalletRefusal(null);
    } else {
      setBlockingStatus(null); // another failure: the load notice may be stale
    }
    if (failure.kind === "api" && failure.error.code === "invalid_credentials") {
      passwordRef.current?.focus(); // the password stays, to be fixed
    }
  }

  if (state.status !== "signedIn") {
    return null; // The guard only mounts this signed in.
  }
  const role = state.user.role;
  const handledByState =
    submit.error?.kind === "api" &&
    (submit.error.error.code === "active_load" ||
      submit.error.error.code === "balance_not_acknowledged" ||
      submit.error.error.code === "wallet_balance");
  const general =
    submit.error === null || handledByState ? null : deletionErrorMessage(submit.error, role);
  const credit = lostCents === null ? null : creditNotice(lostCents);

  return (
    <FormScreen onSubmit={() => void send()}>
      <Stack.Title>{TITLE}</Stack.Title>
      {DELETION_NOTICE_LINES.map((line) => (
        <Text key={line} style={[type.body, { color: colors.label }]}>
          {line}
        </Text>
      ))}
      <PasswordField
        ref={passwordRef}
        label="Para confirmar, digite a sua senha"
        value={password}
        onChangeText={(text) => {
          setPassword(text);
          setFieldErrors((current) => withoutField(current, "password"));
        }}
        error={fieldErrors.password}
        disabled={submit.busy}
        autoComplete="current-password"
        textContentType="password"
      />
      {credit === null || lostCents === null || role !== "shipper" ? null : (
        <>
          <Notice title={credit.title} message={credit.message} />
          <CheckboxField
            label={`Aceito perder ${formatCents(lostCents)} de ${balanceName(role)}`}
            value={acknowledged}
            onValueChange={setAcknowledged}
            disabled={submit.busy}
          />
        </>
      )}
      {walletRefusal === null ? null : (
        <>
          <Notice message={walletBalanceText(walletRefusal)} />
          {walletRefusal.pendingCents === 0 ? (
            // The wallet owns the closing withdrawal dialog: open it through the route param,
            // keeping the feature boundary (account does not import wallet).
            <Button
              label="Sacar tudo"
              variant="secondary"
              onPress={() =>
                router.push({ pathname: "/wallet", params: { closing: String(Date.now()) } })
              }
            />
          ) : null}
        </>
      )}
      {blockingStatus === null ? null : (
        <>
          <Notice
            tone="error"
            title={ACTIVE_LOAD_TITLE}
            message={activeLoadMessage(role, blockingStatus)}
          />
          <LinkButton href="/" label="Ver cargas" variant="secondary" />
        </>
      )}
      <FormAlert message={general} />
      <SubmitButton
        label="Excluir conta"
        busyLabel="Excluindo…"
        busy={submit.busy}
        disabled={submit.coolingDown || (lostCents !== null && !acknowledged)}
        destructive
      />
    </FormScreen>
  );
}
