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
import { colors, spacing, TOUCH_TARGET, type } from "@/theme";
import { useAuth } from "./auth-context";
import { RoleChoice } from "./role-choice";
import {
  type SignupField,
  signupFieldMessages,
  signupFieldMessagesFor,
} from "./signup-field-messages";
import { STORE_FAILED, useAuthSubmit } from "./use-auth-submit";

/** Header title; on the web, the tab title. */
const TITLE = "Criar conta";

/** The order of the fields on the screen; the issues come in the order of the schema. */
const SCREEN_ORDER: readonly SignupField[] = [
  "role",
  "name",
  "email",
  "password",
  "acceptedTermsVersion",
];

/** Body-sized link with a 48 px tall target (AC-03.10). */
const linkStyle = [
  type.body,
  {
    color: colors.tint,
    minHeight: TOUCH_TARGET,
    // One line of 48 px: the text sits in the middle of the target on the web too.
    lineHeight: TOUCH_TARGET,
  },
];

function nameLabel(role: UserRole): string {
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

function nameHelp(role: UserRole): string {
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

/**
 * Signup (rules 1, 3, 11 and 13): account type, email, password and the terms, validated with the
 * API schema before sending, one request at a time, keeping what was typed and chosen on every
 * error. The email never goes to the URL and nothing is logged (rules 2.6 and 13). On success the
 * person is signed in and the guard of the root navigator shows the home of the role.
 */
export function SignupScreen() {
  const { api } = useAuth();
  const [role, setRole] = useState<UserRole | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<SignupField>>({});
  const { submitAndSignIn, busy, coolingDown, error, clearError, storeFailed } = useAuthSubmit();
  const roleRef = useRef<PressableInstance>(null);
  const nameRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const termsRef = useRef<PressableInstance>(null);

  /** Takes the screen reader to the first error in the order of the screen. */
  function pointAt(errors: FieldErrors<SignupField>): void {
    const field = SCREEN_ORDER.find((key) => errors[key] !== undefined);
    if (field === "name" || field === "email" || field === "password") {
      // The field reads its error in the hint.
      const target = field === "name" ? nameRef : field === "email" ? emailRef : passwordRef;
      target.current?.focus();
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
      name,
      email,
      password,
      role: role ?? undefined,
      acceptedTermsVersion: accepted ? CURRENT_TERMS_VERSION : "",
    });
    if (!parsed.success) {
      // Checked on the device: spends no attempt of rule 11.
      const errors = fieldErrorsFrom(parsed.error.issues, signupFieldMessagesFor(role));
      const visible = role === null ? withoutField(errors, "name") : errors;
      setFieldErrors(visible);
      pointAt(visible);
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
        ? fieldErrorsFromApi(outcome.error.error.fields, signupFieldMessagesFor(role))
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
          if (next !== role) {
            setName(""); // the label and the meaning of the field change with the type
          }
          setRole(next);
          setFieldErrors((current) =>
            withoutField<SignupField>(withoutField<SignupField>(current, "role"), "name"),
          );
        }}
        error={fieldErrors.role}
        disabled={busy}
      />
      {role === null ? null : (
        <TextField
          ref={nameRef}
          label={nameLabel(role)}
          description={nameHelp(role)}
          value={name}
          onChangeText={(text) => {
            setName(text);
            setFieldErrors((current) => withoutField(current, "name"));
          }}
          error={fieldErrors.name}
          disabled={busy}
          autoComplete={role === "driver" ? "given-name" : "organization"}
          textContentType={role === "driver" ? "givenName" : "organizationName"}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => emailRef.current?.focus()}
        />
      )}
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
        description={`Pelo menos ${PASSWORD_MIN_LENGTH} caracteres`}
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
