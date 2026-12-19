import { loginRequestSchema } from "@rastreio/shared";
import { Link, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text, type TextInputInstance, View } from "react-native";
import * as authApi from "@/api/auth-api";
import {
  messageForError,
  TOO_MANY_ATTEMPTS_TITLE,
  tooManyAttemptsAnnouncement,
  tooManyAttemptsCountdown,
} from "@/api/error-messages";
import {
  type FieldErrors,
  fieldErrorsFrom,
  fieldErrorsFromApi,
  withoutField,
} from "@/api/field-errors";
import { FormAlert } from "@/components/form-alert";
import { FormScreen } from "@/components/form-screen";
import { PasswordField } from "@/components/password-field";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { Notice } from "@/components/ui/notice";
import { DEFAULT_429_SECONDS } from "@/hooks/use-submit";
import { colors, spacing, TOUCH_TARGET, type } from "@/theme";
import { useAuth } from "./auth-context";
import { type LoginField, loginFieldMessages } from "./login-field-messages";
import { parseLoginNext } from "./login-next";
import { clearPendingLoginNext, setPendingLoginNext } from "./login-next-pending";
import type { SignedOutNotice } from "./session-store";
import { STORE_FAILED, useAuthSubmit } from "./use-auth-submit";

/** Header title; on the web, the tab title. */
const TITLE = "Entrar";

const BRAND = "Rastreio Fácil";
const BRAND_SUBTITLE = "Rastreio de cargas por código";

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

/** Why the user is back at the login (`signedOut.notice`); `platform` is `process.env.EXPO_OS`. */
export function noticeMessage(notice: SignedOutNotice, platform: string | undefined): string {
  switch (notice) {
    case "session_expired":
      return "Sua sessão terminou. Entre de novo.";
    case "logout_incomplete":
      return platform === "web"
        ? "Não foi possível apagar a sessão deste aparelho. Feche esta aba e abra o site de novo."
        : "Não foi possível apagar a sessão deste aparelho. Feche o app e abra de novo.";
    case "account_deleted":
      return "Sua conta foi excluída.";
    default: {
      const _exhaustive: never = notice;
      return _exhaustive;
    }
  }
}

/** The color of the notice: a deleted account is information, not an error (plan 0018). */
export function noticeTone(notice: SignedOutNotice): "error" | "info" {
  switch (notice) {
    case "account_deleted":
      return "info";
    case "session_expired":
    case "logout_incomplete":
      return "error";
    default: {
      const _exhaustive: never = notice;
      return _exhaustive;
    }
  }
}

/**
 * Login (rules 3 and 11): validates with the API schema before sending, one request at a time,
 * keeps what was typed on every error. The email never goes to the URL and nothing is logged
 * (rules 2.6 and 13). On success the guard of the root navigator leaves this screen.
 */
export function LoginScreen() {
  const { state, api } = useAuth();
  const params = useLocalSearchParams<{ next?: string | string[] }>();
  const next = parseLoginNext(params.next);
  const notice = state.status === "signedOut" ? state.notice : null;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<LoginField>>({});
  const [rateLimitAnnouncement, setRateLimitAnnouncement] = useState<string | null>(null);
  const { submitAndSignIn, busy, coolingDown, cooldownRemaining, error, storeFailed } =
    useAuthSubmit();
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const rateLimited = coolingDown && error?.kind === "api" && error.status === 429;

  // `cooldownRemaining` comes from the real clock in `useSubmit`; this only re-renders the visible
  // countdown once a second while it is on screen.
  const [, setClockTick] = useState(0);
  useEffect(() => {
    if (!rateLimited) {
      return;
    }
    const interval = setInterval(() => setClockTick((value) => value + 1), 1000);
    return () => clearInterval(interval);
  }, [rateLimited]);

  async function send(): Promise<void> {
    const parsed = loginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      // Checked on the device: spends no attempt of rule 11.
      const errors = fieldErrorsFrom(parsed.error.issues, loginFieldMessages);
      setFieldErrors(errors);
      (errors.email !== undefined ? emailRef : passwordRef).current?.focus();
      return;
    }
    const outcome = await submitAndSignIn(
      () => authApi.login(api, parsed.data),
      next === null
        ? undefined
        : { beforeSignIn: (response) => setPendingLoginNext(next, response.user.id) },
    );
    if (outcome.kind !== "signedIn") {
      clearPendingLoginNext();
    }
    if (outcome.kind === "skipped" || outcome.kind === "signedIn") {
      return; // Already sending or cooling down; or signed in, and the guard left this screen.
    }
    if (outcome.kind === "failed" && outcome.error.kind === "api" && outcome.error.status === 429) {
      // Announced once with the wait of the start; the visible countdown changes every second.
      setRateLimitAnnouncement(
        tooManyAttemptsAnnouncement(outcome.error.retryAfterSeconds ?? DEFAULT_429_SECONDS),
      );
    }
    setFieldErrors(
      outcome.kind === "failed" &&
        outcome.error.kind === "api" &&
        outcome.error.error.code === "invalid_body"
        ? fieldErrorsFromApi(outcome.error.error.fields, loginFieldMessages)
        : {},
    );
  }

  const general = storeFailed
    ? STORE_FAILED
    : error === null || rateLimited
      ? null
      : messageForError(error);

  return (
    <FormScreen onSubmit={() => void send()}>
      <Stack.Title>{TITLE}</Stack.Title>
      <View style={{ gap: spacing.xs }}>
        <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
          {BRAND}
        </Text>
        <Text style={[type.callout, { color: colors.secondaryLabel }]}>{BRAND_SUBTITLE}</Text>
      </View>
      <FormAlert
        message={notice === null ? null : noticeMessage(notice, process.env.EXPO_OS)}
        tone={notice === null ? "error" : noticeTone(notice)}
      />
      <Text style={[type.body, { color: colors.secondaryLabel }]}>
        Entre com o seu e-mail e senha.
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
        disabled={busy || rateLimited}
        autoComplete="current-password"
        textContentType="password"
      />
      {/* No params: the email typed here never goes to the URL (plan 0014, Em aberto 6). */}
      <Link href="/forgot-password" style={linkStyle}>
        <Text>Esqueci a senha</Text>
      </Link>
      {rateLimited ? (
        <Notice
          tone="error"
          title={TOO_MANY_ATTEMPTS_TITLE}
          message={tooManyAttemptsCountdown(cooldownRemaining)}
          live={false}
          announcement={rateLimitAnnouncement}
        />
      ) : (
        <FormAlert message={general} />
      )}
      <SubmitButton label="Entrar" busyLabel="Entrando…" busy={busy} disabled={coolingDown} />
      {rateLimited ? null : (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "center",
            alignItems: "center",
            gap: spacing.xs,
          }}
        >
          <Text style={[type.body, { color: colors.secondaryLabel }]}>Ainda não tem conta?</Text>
          <Link href="/signup" style={linkStyle}>
            <Text>Criar conta</Text>
          </Link>
        </View>
      )}
    </FormScreen>
  );
}
