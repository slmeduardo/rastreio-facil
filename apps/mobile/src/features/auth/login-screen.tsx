import { type AuthResponse, loginRequestSchema } from "@rastreio/shared";
import { Stack } from "expo-router";
import { type Ref, useRef, useState } from "react";
import { Text, type TextInputInstance } from "react-native";
import * as authApi from "@/api/auth-api";
import { messageForError } from "@/api/error-messages";
import { type FieldErrors, fieldErrorsFrom, fieldErrorsFromApi } from "@/api/field-errors";
import { FormAlert } from "@/components/form-alert";
import { FormScreen, useFormSubmit } from "@/components/form-screen";
import { SubmitButton } from "@/components/submit-button";
import { TextField, type TextFieldProps } from "@/components/text-field";
import { useSubmit } from "@/hooks/use-submit";
import { colors, type } from "@/theme";
import { useAuth } from "./auth-context";
import { type LoginField, loginFieldMessages } from "./login-field-messages";
import type { SignedOutNotice } from "./session-store";

/** Header title; on the web, the tab title. */
const TITLE = "Entrar";
const STORE_FAILED = "Não foi possível guardar a sessão neste aparelho. Tente de novo.";

/** Why the user is back at the login (`signedOut.notice`); `platform` is `process.env.EXPO_OS`. */
export function noticeMessage(notice: SignedOutNotice, platform: string | undefined): string {
  switch (notice) {
    case "session_expired":
      return "Sua sessão terminou. Entre de novo.";
    case "logout_incomplete":
      return platform === "web"
        ? "Não foi possível apagar a sessão deste aparelho. Feche esta aba e abra o site de novo."
        : "Não foi possível apagar a sessão deste aparelho. Feche o app e abra de novo.";
    default: {
      const _exhaustive: never = notice;
      return _exhaustive;
    }
  }
}

function withoutField(errors: FieldErrors<LoginField>, field: LoginField) {
  const { [field]: _removed, ...rest } = errors;
  return rest;
}

/**
 * Login (rules 3 and 11): validates with the API schema before sending, one request at a time,
 * keeps what was typed on every error. The email never goes to the URL and nothing is logged
 * (rules 2.6 and 13). On success the guard of the root navigator leaves this screen.
 */
export function LoginScreen() {
  const { state, signIn, api } = useAuth();
  const notice = state.status === "signedOut" ? state.notice : null;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<LoginField>>({});
  const [storeFailed, setStoreFailed] = useState(false);
  const { submit, busy, coolingDown, error } = useSubmit<AuthResponse>();
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  async function send(): Promise<void> {
    const parsed = loginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      // Checked on the device: spends no attempt of rule 11.
      const errors = fieldErrorsFrom(parsed.error.issues, loginFieldMessages);
      setFieldErrors(errors);
      (errors.email !== undefined ? emailRef : passwordRef).current?.focus();
      return;
    }
    let signInFailed = false;
    const result = await submit(async () => {
      const response = await authApi.login(api, parsed.data);
      // Inside the submit, so the button stays busy until the session is written.
      if (response.ok) {
        signInFailed = !(await signIn(response.data)).ok;
      }
      return response;
    });
    if (result === null || (result.ok && !signInFailed)) {
      return; // Already sending or cooling down; or signed in, and the guard left this screen.
    }
    setStoreFailed(signInFailed);
    setFieldErrors(
      !result.ok && result.error.kind === "api" && result.error.error.code === "invalid_body"
        ? fieldErrorsFromApi(result.error.error.fields, loginFieldMessages)
        : {},
    );
  }

  const general = storeFailed ? STORE_FAILED : error === null ? null : messageForError(error);

  return (
    <FormScreen onSubmit={() => void send()}>
      <Stack.Title>{TITLE}</Stack.Title>
      <FormAlert message={notice === null ? null : noticeMessage(notice, process.env.EXPO_OS)} />
      <Text style={[type.body, { color: colors.secondaryLabel }]}>
        Entre com o e-mail e a senha da sua conta.
      </Text>
      <TextField
        ref={emailRef}
        label="E-mail"
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          setFieldErrors((current) => withoutField(current, "email"));
        }}
        error={fieldErrors.email}
        disabled={busy}
        autoComplete="username"
        textContentType="username"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <PasswordField
        ref={passwordRef}
        label="Senha"
        value={password}
        onChangeText={(text) => {
          setPassword(text);
          setFieldErrors((current) => withoutField(current, "password"));
        }}
        error={fieldErrors.password}
        disabled={busy}
        autoComplete="current-password"
        textContentType="password"
      />
      <FormAlert message={general} />
      <SubmitButton label="Entrar" busyLabel="Entrando…" busy={busy} disabled={coolingDown} />
    </FormScreen>
  );
}

/** The last field: "go" on the keyboard submits the enclosing form (a real submit on the web). */
function PasswordField(props: TextFieldProps & { ref: Ref<TextInputInstance> }) {
  const form = useFormSubmit();
  return (
    <TextField
      {...props}
      secureToggle
      returnKeyType="go"
      onSubmitEditing={() => form?.requestSubmit()}
    />
  );
}
