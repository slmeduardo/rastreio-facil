import { type AuthUser, updateNameRequestSchema } from "@rastreio/shared";
import { Stack, useRouter } from "expo-router";
import { useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import * as authApi from "@/api/auth-api";
import type { ClientError } from "@/api/client";
import { messageForSignedInAction, SIGNED_IN_ACTION_FAILED } from "@/api/error-messages";
import {
  type FieldErrors,
  type FieldMessages,
  fieldErrorsFrom,
  fieldErrorsFromApi,
  withoutField,
} from "@/api/field-errors";
import { FormAlert } from "@/components/form-alert";
import { FormScreen } from "@/components/form-screen";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { useAuth } from "@/features/auth/auth-context";
import { nameMessage } from "@/features/auth/signup-field-messages";
import { useSubmit } from "@/hooks/use-submit";

/** Header title; on the web, the tab title. */
const TITLE = "Alterar nome";

type NameField = "name";

function nameLabel(role: AuthUser["role"]): string {
  switch (role) {
    case "driver":
      return "Seu primeiro nome";
    case "shipper":
      return "Nome da empresa";
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}

function nameHelp(role: AuthUser["role"]): string {
  switch (role) {
    case "driver":
      return "O embarcador da carga vê só este nome.";
    case "shipper":
      return "Aparece no topo do site e para o motorista da carga.";
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}

function nameFieldMessages(role: AuthUser["role"]): FieldMessages<NameField> {
  return { name: (issue) => nameMessage(role, issue) };
}

function isNameInvalidBody(error: ClientError | null): boolean {
  return (
    error?.kind === "api" &&
    error.error.code === "invalid_body" &&
    error.error.fields.includes("name")
  );
}

/**
 * Alterar nome (AC-03.3, ADR 0056): the same rules as signup, with the role's label and help. The
 * name lives only in this screen's state and the request body; it never goes to the URL, the
 * navigation state or a log. On success the session user is replaced and the screen returns to
 * Conta.
 */
export function EditNameScreen() {
  const { state } = useAuth();
  if (state.status !== "signedIn") {
    return null; // The guard only mounts this signed in.
  }
  return <EditNameForm key={state.user.id} user={state.user} />;
}

function EditNameForm({ user }: { user: AuthUser }) {
  const { api, accountScope, replaceUser } = useAuth();
  const router = useRouter();
  const [name, setName] = useState(user.name ?? "");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<NameField>>({});
  // The account scope was aborted by a new token of the same account during the request.
  const [interrupted, setInterrupted] = useState(false);
  const submit = useSubmit<{ user: AuthUser }>();
  const nameRef = useRef<TextInputInstance>(null);
  const messages = nameFieldMessages(user.role);

  async function send(): Promise<void> {
    const parsed = updateNameRequestSchema.safeParse({ name });
    if (!parsed.success) {
      // Checked on the device: spends no attempt of rule 11.
      const errors = fieldErrorsFrom(parsed.error.issues, messages);
      setFieldErrors(errors);
      if (errors.name !== undefined) {
        nameRef.current?.focus(); // the field reads its error in the hint
      }
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    setInterrupted(false);
    const result = await submit.submit(() => authApi.updateName(api, scope, parsed.data));
    if (result === null) {
      return; // already sending or cooling down
    }
    if (scope.signal.aborted) {
      // Another account: the signed-in area starts over, nothing of this one is drawn. The same
      // account (a new token from another tab, or adopted after a `401`) keeps this screen: say
      // the action did not finish instead of a network error.
      if (accountScope()?.userId === scope.userId) {
        setInterrupted(true);
      }
      return;
    }
    if (result.ok) {
      await replaceUser(result.data.user);
      if (scope.signal.aborted) {
        return;
      }
      router.dismissTo("/account");
      return;
    }
    const failure = result.error;
    if (
      failure.kind === "api" &&
      failure.error.code === "invalid_body" &&
      failure.error.fields.includes("name")
    ) {
      setFieldErrors(fieldErrorsFromApi(failure.error.fields, messages));
      nameRef.current?.focus();
      return;
    }
    setFieldErrors({});
  }

  const general = interrupted
    ? SIGNED_IN_ACTION_FAILED
    : submit.error === null || isNameInvalidBody(submit.error)
      ? null
      : messageForSignedInAction(submit.error);

  return (
    <FormScreen onSubmit={() => void send()}>
      <Stack.Title>{TITLE}</Stack.Title>
      <TextField
        ref={nameRef}
        label={nameLabel(user.role)}
        description={nameHelp(user.role)}
        value={name}
        onChangeText={(text) => {
          setName(text);
          setFieldErrors((current) => withoutField(current, "name"));
        }}
        error={fieldErrors.name}
        disabled={submit.busy}
        autoComplete={user.role === "driver" ? "given-name" : "organization"}
        textContentType={user.role === "driver" ? "givenName" : "organizationName"}
        autoCapitalize="words"
        autoCorrect={false}
      />
      <FormAlert message={general} />
      <SubmitButton
        label="Salvar"
        busyLabel="Salvando…"
        busy={submit.busy}
        disabled={submit.coolingDown}
      />
    </FormScreen>
  );
}
