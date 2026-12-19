import {
  ADMIN_CODE_PATTERN,
  type AdminLoginResponse,
  type AdminVerifyResponse,
  adminLoginRequestSchema,
  adminLoginVerifyRequestSchema,
} from "@rastreio/shared";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Text, type TextInputInstance, View } from "react-native";
import * as adminApi from "@/api/admin-api";
import { messageForError } from "@/api/error-messages";
import {
  type FieldErrors,
  type FieldMessages,
  fieldErrorsFrom,
  fieldErrorsFromApi,
  withoutField,
} from "@/api/field-errors";
import { FormAlert } from "@/components/form-alert";
import { FormScreen } from "@/components/form-screen";
import { PasswordField } from "@/components/password-field";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";
import { useAdmin } from "./admin-session";

const TITLE = "Painel do suporte";
const CODE_SENT = "Enviamos um código para o seu e-mail.";

type CredentialField = "email" | "password";

const credentialMessages: FieldMessages<CredentialField> = {
  email: () => "Digite um e-mail válido.",
  password: (issue) =>
    issue !== null && issue.code === "too_small" && issue.minimum === 1
      ? "Digite a senha."
      : "Confira a senha.",
};

type CodeField = "code";

const codeMessages: FieldMessages<CodeField> = {
  code: () => "Digite o código de 6 dígitos.",
};

/** `/admin/login`: email and password first, then the six-digit code sent by email. */
export function AdminLoginScreen() {
  const { api, signIn } = useAdmin();
  const router = useRouter();
  const [step, setStep] = useState<"credentials" | "code">("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [credentialErrors, setCredentialErrors] = useState<FieldErrors<CredentialField>>({});
  const [codeErrors, setCodeErrors] = useState<FieldErrors<CodeField>>({});
  const credentialsSubmit = useSubmit<AdminLoginResponse>();
  const verifySubmit = useSubmit<AdminVerifyResponse>();
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  async function sendCredentials(): Promise<void> {
    const parsed = adminLoginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors = fieldErrorsFrom(parsed.error.issues, credentialMessages);
      setCredentialErrors(errors);
      (errors.email !== undefined ? emailRef : passwordRef).current?.focus();
      return;
    }
    const result = await credentialsSubmit.submit(() => adminApi.login(api, parsed.data));
    if (result?.ok) {
      setChallengeId(result.data.challengeId);
      setCode("");
      setCodeErrors({});
      verifySubmit.clearError();
      setStep("code");
      return;
    }
    if (
      result !== null &&
      result.error.kind === "api" &&
      result.error.error.code === "invalid_body"
    ) {
      setCredentialErrors(fieldErrorsFromApi(result.error.error.fields, credentialMessages));
    }
  }

  async function verifyCode(): Promise<void> {
    if (challengeId === null) {
      return;
    }
    const parsed = adminLoginVerifyRequestSchema.safeParse({ challengeId, code });
    if (!parsed.success || !ADMIN_CODE_PATTERN.test(code)) {
      setCodeErrors(
        parsed.success
          ? { code: codeMessages.code(null) }
          : fieldErrorsFrom(parsed.error.issues, codeMessages),
      );
      return;
    }
    const result = await verifySubmit.submit(() => adminApi.verifyLogin(api, parsed.data));
    if (result?.ok) {
      signIn(result.data);
      router.replace("/admin");
    }
  }

  function backToCredentials(): void {
    setStep("credentials");
    setCode("");
    setCodeErrors({});
    setChallengeId(null);
    verifySubmit.clearError();
  }

  if (step === "code") {
    return (
      <FormScreen onSubmit={() => void verifyCode()}>
        <View style={{ gap: spacing.xs }}>
          <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
            {TITLE}
          </Text>
          <Text style={[type.body, { color: colors.secondaryLabel }]}>{CODE_SENT}</Text>
        </View>
        <TextField
          label="Código"
          value={code}
          onChangeText={(text) => {
            setCode(text.replace(/\D/g, "").slice(0, 6));
            setCodeErrors((current) => withoutField(current, "code"));
          }}
          error={codeErrors.code}
          disabled={verifySubmit.busy}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
          returnKeyType="go"
          onSubmitEditing={() => void verifyCode()}
        />
        <FormAlert
          message={verifySubmit.error === null ? null : messageForError(verifySubmit.error)}
        />
        <SubmitButton
          label="Entrar"
          busyLabel="Entrando…"
          busy={verifySubmit.busy}
          disabled={verifySubmit.coolingDown}
        />
        <SubmitButton
          label="Voltar"
          variant="secondary"
          busyLabel="Voltando…"
          onPress={backToCredentials}
        />
      </FormScreen>
    );
  }

  return (
    <FormScreen onSubmit={() => void sendCredentials()}>
      <View style={{ gap: spacing.xs }}>
        <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
          {TITLE}
        </Text>
        <Text style={[type.body, { color: colors.secondaryLabel }]}>
          Entre com o seu e-mail e senha.
        </Text>
      </View>
      <TextField
        ref={emailRef}
        label="E-mail"
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          setCredentialErrors((current) => withoutField(current, "email"));
        }}
        error={credentialErrors.email}
        disabled={credentialsSubmit.busy}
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
          setCredentialErrors((current) => withoutField(current, "password"));
        }}
        error={credentialErrors.password}
        disabled={credentialsSubmit.busy || credentialsSubmit.coolingDown}
        autoComplete="current-password"
        textContentType="password"
      />
      <FormAlert
        message={credentialsSubmit.error === null ? null : messageForError(credentialsSubmit.error)}
      />
      <SubmitButton
        label="Entrar"
        busyLabel="Entrando…"
        busy={credentialsSubmit.busy}
        disabled={credentialsSubmit.coolingDown}
      />
    </FormScreen>
  );
}
