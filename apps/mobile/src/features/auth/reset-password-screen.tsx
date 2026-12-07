import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordResetConfirmSchema,
  RESET_PASSWORD_PATH,
} from "@rastreio/shared";
import { Link, Stack, useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, type TextInputInstance } from "react-native";
import * as authApi from "@/api/auth-api";
import type { ClientError } from "@/api/client";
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
import { LINK_REPLACED_MESSAGE, LINK_TOO_MANY_ATTEMPTS } from "@/links/link-messages";
import { LinkProblem } from "@/links/link-problem";
import { linkTokens } from "@/links/link-token";
import { forgetIfCurrent, useLinkToken } from "@/links/use-link-token";
import { ExitToStart } from "@/navigation/exit-to-start";
import { colors, FORM_MAX_WIDTH, spacing, type } from "@/theme";
import { useAuth } from "./auth-context";
import { newPasswordMessage } from "./password-messages";
import { type ResetOutcome, resetPasswordView } from "./reset-password-view";
import { useAuthSubmit } from "./use-auth-submit";

/** Header title; on the web, the tab title. */
const TITLE = "Nova senha";

const STORE_FAILED_AFTER_RESET =
  "Sua senha foi trocada, mas não foi possível guardar a sessão neste aparelho. Entre com a senha nova.";

type ResetPasswordField = "password";

/** The token is the link's: only the password gets a text under a field. */
const resetPasswordFieldMessages: FieldMessages<ResetPasswordField> = {
  password: newPasswordMessage,
};

const linkStyle = [type.body, { color: colors.tint }];

/** The route (`/reset-password`, outside both groups). */
export function ResetPasswordScreen() {
  return <ResetPasswordContent platform={process.env.EXPO_OS} />;
}

/**
 * The new password of an email link (plan 0015; rules 3, 11, 2.6 and 13): the token comes from the
 * capture before the router (`linkTokens`), never from the URL, and is only sent when the person
 * taps "Salvar nova senha". After the `200` the person is signed in as the account of the link and
 * leaves to `/`, where the home shows the whole email. Nothing is logged.
 *
 * `platform` is `process.env.EXPO_OS`, a prop so the tests cover the web text of "no link".
 */
export function ResetPasswordContent({ platform }: { platform: string | undefined }) {
  const { state } = useAuth();
  const router = useRouter();
  const { link, replaced } = useLinkToken(RESET_PASSWORD_PATH);
  // Above the form's `key`: a new token remounts the form, never this.
  const [outcome, setOutcome] = useState<ResetOutcome | null>(null);
  // A changed password is final: a later answer (an older form still running) never replaces it.
  const keepOutcome = useCallback((next: ResetOutcome) => {
    setOutcome((current) =>
      current?.kind === "signedIn" || current?.kind === "storeFailed" ? current : next,
    );
  }, []);
  const view = resetPasswordView({
    link,
    replaced,
    outcome,
    signedInEmail: state.status === "signedIn" ? state.user.email : null,
  });
  const done = view.kind === "done";
  // Signed in, the guard of (auth) would send "/forgot-password" to "/": no link to ask for one.
  const canRequestNew = state.status !== "signedIn";

  useEffect(() => {
    if (done) {
      // Changes the route even when "/" is not in the stack (opened directly, or over the login).
      router.dismissTo("/");
    }
  }, [done, router]);

  switch (view.kind) {
    case "done":
      return null;
    case "form":
      return (
        <ResetPasswordForm
          key={view.token}
          token={view.token}
          signedInAs={view.signedInAs}
          replaced={view.replaced}
          onOutcome={keepOutcome}
        />
      );
    case "noLink":
      return (
        <Page>
          <LinkProblem
            kind="none"
            platform={platform}
            requestHref="/forgot-password"
            canRequestNew={canRequestNew}
          />
        </Page>
      );
    case "incomplete":
      return (
        <Page>
          <LinkProblem
            kind="malformed"
            platform={platform}
            requestHref="/forgot-password"
            canRequestNew={canRequestNew}
          />
        </Page>
      );
    case "invalid":
      return (
        <Page>
          <LinkProblem
            kind="invalid"
            platform={platform}
            message={view.message ?? undefined}
            requestHref="/forgot-password"
            canRequestNew={canRequestNew}
          />
        </Page>
      );
    case "storeFailed":
      return (
        <Page>
          <FormAlert message={STORE_FAILED_AFTER_RESET} />
          {/* Signed in in another tab meanwhile: the guard sends to "/". */}
          <Link href="/login" replace style={linkStyle}>
            <Text>Ir para o login</Text>
          </Link>
          <ExitToStart />
        </Page>
      );
    default: {
      const _exhaustive: never = view;
      return _exhaustive;
    }
  }
}

/** The states without a form: the title and the text, laid out like the form. */
function Page({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{
        padding: spacing.lg,
        gap: spacing.md,
        width: "100%",
        maxWidth: FORM_MAX_WIDTH,
        alignSelf: "center",
      }}
    >
      <Stack.Title>{TITLE}</Stack.Title>
      {children}
    </ScrollView>
  );
}

/** The field text of a `400 invalid_body` about the password: the general text is not needed. */
function aboutPassword(error: ClientError | null): boolean {
  return (
    error?.kind === "api" &&
    error.error.code === "invalid_body" &&
    error.error.fields.includes("password")
  );
}

/**
 * Mounted with `key={token}`: a new link starts it over (password, errors and the submit state),
 * so a password typed for one link is never sent with another.
 */
function ResetPasswordForm({
  token,
  signedInAs,
  replaced,
  onOutcome,
}: {
  token: string;
  signedInAs: string | null;
  replaced: boolean;
  onOutcome: (outcome: ResetOutcome) => void;
}) {
  const { api } = useAuth();
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ResetPasswordField>>({});
  const { submitAndSignIn, busy, coolingDown, error } = useAuthSubmit();
  const passwordRef = useRef<TextInputInstance>(null);

  /**
   * Keeps running after this form unmounts (a new link or "Ir para o início" during the request):
   * a link outcome of the old token is stale for the precedence, `forgetIfCurrent` never drops a
   * newer link, and a changed password ends the flow on purpose.
   */
  async function send(): Promise<void> {
    const parsed = passwordResetConfirmSchema.safeParse({ token, password });
    if (!parsed.success) {
      // Checked on the device: spends no attempt of rule 11.
      const errors = fieldErrorsFrom(parsed.error.issues, resetPasswordFieldMessages);
      setFieldErrors(errors);
      if (errors.password !== undefined) {
        passwordRef.current?.focus(); // the field reads its error in the hint
      }
      return;
    }
    const outcome = await submitAndSignIn(() => authApi.confirmPasswordReset(api, parsed.data));
    switch (outcome.kind) {
      case "skipped":
        return; // already sending or cooling down
      case "signedIn":
      case "storeFailed":
        // The outcome first: the view never shows "no link" in between.
        onOutcome({ kind: outcome.kind });
        forgetIfCurrent(linkTokens, RESET_PASSWORD_PATH, token);
        return;
      case "failed":
        break;
      default: {
        const _exhaustive: never = outcome;
        return _exhaustive;
      }
    }
    const failure = outcome.error;
    if (failure.kind !== "api") {
      return; // network or unexpected: the default text, the token and the password stay
    }
    switch (failure.error.code) {
      case "invalid_token":
        onOutcome({ kind: "invalid", token });
        forgetIfCurrent(linkTokens, RESET_PASSWORD_PATH, token);
        return;
      case "too_many_attempts":
        // Only unknown, expired or lost tokens are counted: this one never passes again.
        onOutcome({
          kind: "tooManyAttempts",
          token,
          message: messageForError(failure, { too_many_attempts: LINK_TOO_MANY_ATTEMPTS }),
        });
        forgetIfCurrent(linkTokens, RESET_PASSWORD_PATH, token);
        return;
      case "invalid_body":
        if (failure.error.fields.includes("token")) {
          onOutcome({ kind: "incomplete", token }); // the same cut text: the token stays
          return;
        }
        setFieldErrors(fieldErrorsFromApi(failure.error.fields, resetPasswordFieldMessages));
        return;
      default:
        return; // `503` and the rest: the default text; the token stays
    }
  }

  const general = error === null || aboutPassword(error) ? null : messageForError(error);

  return (
    <FormScreen onSubmit={() => void send()}>
      <Stack.Title>{TITLE}</Stack.Title>
      {replaced ? <FormAlert message={LINK_REPLACED_MESSAGE} /> : null}
      <Text style={[type.body, { color: colors.secondaryLabel }]}>
        Crie uma nova senha para a sua conta.
      </Text>
      {signedInAs === null ? null : (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>
          Você está conectado como {signedInAs}. Ao salvar a nova senha, você entra na conta deste
          link.
        </Text>
      )}
      <PasswordField
        ref={passwordRef}
        label="Nova senha"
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
      <FormAlert message={general} />
      <SubmitButton
        label="Salvar nova senha"
        busyLabel="Salvando…"
        busy={busy}
        disabled={coolingDown}
      />
      <ExitToStart />
    </FormScreen>
  );
}
