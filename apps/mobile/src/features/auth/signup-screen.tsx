import {
  CURRENT_TERMS_VERSION,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  signupRequestSchema,
  type UserRole,
} from "@rastreio/shared";
import { Link, Stack } from "expo-router";
import { useRef, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  type PressableInstance,
  Text,
  type TextInputInstance,
  View,
} from "react-native";
import * as authApi from "@/api/auth-api";
import { messageForError } from "@/api/error-messages";
import {
  type FieldErrors,
  fieldErrorsFrom,
  fieldErrorsFromApi,
  withoutField,
} from "@/api/field-errors";
import { CheckboxField } from "@/components/checkbox-field";
import { FormAlert } from "@/components/form-alert";
import { FormScreen } from "@/components/form-screen";
import { PasswordField } from "@/components/password-field";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { termsVersionLabel } from "@/features/legal/terms-version";
import { colors, spacing, type } from "@/theme";
import { useAuth } from "./auth-context";
import { RoleChoice } from "./role-choice";
import { type SignupField, signupFieldMessages } from "./signup-field-messages";
import { STORE_FAILED, useAuthSubmit } from "./use-auth-submit";

/** Header title; on the web, the tab title. */
const TITLE = "Criar conta";

/** The order of the fields on the screen; the issues come in the order of the schema. */
const SCREEN_ORDER: readonly SignupField[] = ["role", "email", "password", "acceptedTermsVersion"];

const linkStyle = [type.body, { color: colors.tint }];

/**
 * Signup (rules 1, 3, 11 and 13): account type, email, password and the terms, validated with the
 * API schema before sending, one request at a time, keeping what was typed and chosen on every
 * error. The email never goes to the URL and nothing is logged (rules 2.6 and 13). On success the
 * person is signed in and the guard of the root navigator shows the home of the role.
 */
export function SignupScreen() {
  const { api } = useAuth();
  const [role, setRole] = useState<UserRole | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<SignupField>>({});
  const { submitAndSignIn, busy, coolingDown, error, clearError, storeFailed } = useAuthSubmit();
  const roleRef = useRef<PressableInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const termsRef = useRef<PressableInstance>(null);

  /** Takes the screen reader to the first error in the order of the screen. */
  function pointAt(errors: FieldErrors<SignupField>): void {
    const field = SCREEN_ORDER.find((name) => errors[name] !== undefined);
    if (field === "email" || field === "password") {
      // The field reads its error in the hint.
      (field === "email" ? emailRef : passwordRef).current?.focus();
    } else if (field !== undefined) {
      if (Platform.OS === "web") {
        // react-native-web has no announceForAccessibility; the text has role="alert".
        (field === "role" ? roleRef : termsRef).current?.focus();
      } else {
        AccessibilityInfo.announceForAccessibility(signupFieldMessages[field](null));
      }
    }
  }

  async function send(): Promise<void> {
    const parsed = signupRequestSchema.safeParse({
      email,
      password,
      role: role ?? undefined,
      acceptedTermsVersion: accepted ? CURRENT_TERMS_VERSION : "",
    });
    if (!parsed.success) {
      // Checked on the device: spends no attempt of rule 11.
      const errors = fieldErrorsFrom(parsed.error.issues, signupFieldMessages);
      setFieldErrors(errors);
      pointAt(errors);
      return;
    }
    const outcome = await submitAndSignIn(() => authApi.signup(api, parsed.data));
    if (outcome.kind === "skipped" || outcome.kind === "signedIn") {
      return; // Already sending or cooling down; or signed in, and the guard left this screen.
    }
    setFieldErrors(
      outcome.kind === "failed" &&
        outcome.error.kind === "api" &&
        outcome.error.error.code === "invalid_body"
        ? fieldErrorsFromApi(outcome.error.error.fields, signupFieldMessages)
        : {},
    );
  }

  const emailTaken = !storeFailed && error?.kind === "api" && error.error.code === "email_taken";
  const general = storeFailed ? STORE_FAILED : error === null ? null : messageForError(error);

  return (
    <FormScreen onSubmit={() => void send()}>
      <Stack.Title>{TITLE}</Stack.Title>
      <Text style={[type.body, { color: colors.secondaryLabel }]}>
        Crie sua conta com e-mail e senha.
      </Text>
      <RoleChoice
        ref={roleRef}
        value={role}
        onChange={(next) => {
          setRole(next);
          setFieldErrors((current) => withoutField(current, "role"));
        }}
        error={fieldErrors.role}
        disabled={busy}
      />
      <TextField
        ref={emailRef}
        label="E-mail"
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          setFieldErrors((current) => withoutField(current, "email"));
          if (emailTaken) {
            clearError(); // it spoke of the previous email
          }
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
        description={`De ${PASSWORD_MIN_LENGTH} a ${PASSWORD_MAX_LENGTH} caracteres.`}
        disabled={busy}
        autoComplete="new-password"
        textContentType="newPassword"
        passwordRules={`minlength: ${PASSWORD_MIN_LENGTH}; maxlength: ${PASSWORD_MAX_LENGTH};`}
      />
      <View style={{ gap: spacing.xs }}>
        <CheckboxField
          ref={termsRef}
          label="Li e aceito os termos de uso e a política de privacidade"
          value={accepted}
          onValueChange={(next) => {
            setAccepted(next);
            setFieldErrors((current) => withoutField(current, "acceptedTermsVersion"));
          }}
          error={fieldErrors.acceptedTermsVersion}
          disabled={busy}
        />
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
          Versão: {termsVersionLabel(CURRENT_TERMS_VERSION)}
        </Text>
        <Link href="/terms" style={linkStyle}>
          <Text>Ler os termos</Text>
        </Link>
      </View>
      <FormAlert message={general} />
      {emailTaken ? (
        <>
          <Link href="/login" dismissTo style={linkStyle}>
            <Text>Ir para o login</Text>
          </Link>
          <Link href="/forgot-password" style={linkStyle}>
            <Text>Esqueci a senha</Text>
          </Link>
        </>
      ) : null}
      <SubmitButton
        label="Criar conta"
        busyLabel="Criando conta…"
        busy={busy}
        disabled={coolingDown}
      />
      <Link href="/login" dismissTo style={[linkStyle, { alignSelf: "center" }]}>
        <Text>Já tenho conta</Text>
      </Link>
    </FormScreen>
  );
}
