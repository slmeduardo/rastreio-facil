import { emailSchema, passwordResetRequestSchema } from "@rastreio/shared";
import { Link, Stack } from "expo-router";
import { useRef, useState } from "react";
import { Text, type TextInputInstance } from "react-native";
import * as authApi from "@/api/auth-api";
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
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { Notice } from "@/components/ui/notice";
import { useResendCooldown } from "@/hooks/use-resend-cooldown";
import { useSubmit } from "@/hooks/use-submit";
import { colors, TOUCH_TARGET, type } from "@/theme";
import { useAuth } from "./auth-context";
import { maskEmail } from "./mask-email";

/** Header title; on the web, the tab title. */
const TITLE = "Esqueci a senha";

type ForgotPasswordField = "email";

/** Texts under the field, declared by the screen (like the new password's). */
export const forgotPasswordFieldMessages: FieldMessages<ForgotPasswordField> = {
  email: () => "Digite um e-mail válido.",
};

const NOTICE_TITLE = "Confira o seu e-mail";

/**
 * The notice after a `202`: the same whether the account exists or not (rules 2.6 and 13), with
 * the email masked.
 */
function sentMessage(email: string): string {
  return `Se existir uma conta com ${maskEmail(email)}, o link chega em alguns minutos. Veja também o spam.`;
}

/** The email as the API compares it (trim + lowercase), or `null` when it is not an email. */
export function normalizedEmail(text: string): string | null {
  const parsed = emailSchema.safeParse(text);
  return parsed.success ? parsed.data : null;
}

/**
 * Forgot password (plan 0016; rules 3 and 11): asks for the link of a new password. The answer never
 * says whether the account exists, and the same email waits a minute before it can be asked again
 * (the API limits too). The email lives only in this screen and the body of the request: never in
 * the URL, the navigation state or a log (rules 2.6 and 13).
 */
export function ForgotPasswordScreen() {
  const { api } = useAuth();
  const [email, setEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ForgotPasswordField>>({});
  // The normalized email of the last `202`; the ref for `send`, like `isCoolingDown()`.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const sentToRef = useRef<string | null>(null);
  // A new mount of the notice after each `202` announces the answer again.
  const [noticeId, setNoticeId] = useState(0);
  const submit = useSubmit<undefined>();
  const cooldown = useResendCooldown();
  const emailRef = useRef<TextInputInstance>(null);

  async function send(): Promise<void> {
    const parsed = passwordResetRequestSchema.safeParse({ email });
    if (!parsed.success) {
      // Checked on the device: spends no attempt of rule 11.
      setFieldErrors(fieldErrorsFrom(parsed.error.issues, forgotPasswordFieldMessages));
      emailRef.current?.focus(); // the field reads its error in the hint
      return;
    }
    const target = parsed.data.email;
    // The button off is not enough: the keyboard and the web's Enter call this directly.
    if (cooldown.isCoolingDown() && target === sentToRef.current) {
      return;
    }
    const result = await submit.submit(() => authApi.requestPasswordReset(api, parsed.data));
    if (result === null) {
      return; // already sending or cooling down after an error
    }
    if (result.ok) {
      sentToRef.current = target;
      setSentTo(target);
      setNoticeId((current) => current + 1);
      cooldown.start();
      setFieldErrors({});
      return;
    }
    const failure = result.error;
    setFieldErrors(
      failure.kind === "api" && failure.error.code === "invalid_body"
        ? fieldErrorsFromApi(failure.error.fields, forgotPasswordFieldMessages)
        : {},
    );
  }

  const fieldIsSentTo = sentTo !== null && normalizedEmail(email) === sentTo;
  const sameEmailCoolingDown = cooldown.coolingDown && fieldIsSentTo;
  // One notice: the error of the last send wins over the notice of the last `202`.
  const errorText = submit.error === null ? null : messageForError(submit.error);
  const notice =
    sentTo !== null && fieldIsSentTo && errorText === null ? sentMessage(sentTo) : null;

  return (
    <FormScreen onSubmit={() => void send()}>
      <Stack.Title>{TITLE}</Stack.Title>
      <Text style={[type.body, { color: colors.secondaryLabel }]}>
        Mandamos um link para criar uma senha nova.
      </Text>
      <TextField
        ref={emailRef}
        label="E-mail"
        value={email}
        onChangeText={(text) => {
          // The wait and `sentTo` stay: the same email typed again is still waiting.
          setEmail(text);
          setFieldErrors((current) => withoutField(current, "email"));
        }}
        error={fieldErrors.email}
        disabled={submit.busy}
        autoComplete="username"
        textContentType="username"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="send"
        onSubmitEditing={() => void send()}
      />
      {errorText !== null ? (
        <FormAlert message={errorText} />
      ) : notice !== null ? (
        <Notice key={noticeId} tone="success" title={NOTICE_TITLE} message={notice} />
      ) : null}
      <SubmitButton
        label={fieldIsSentTo ? "Enviar de novo" : "Enviar link"}
        busyLabel="Enviando…"
        busy={submit.busy}
        disabled={submit.coolingDown || sameEmailCoolingDown}
      />
      <Link
        href="/login"
        dismissTo
        style={[
          type.body,
          {
            color: colors.tint,
            alignSelf: "center",
            minHeight: TOUCH_TARGET,
            lineHeight: TOUCH_TARGET,
          },
        ]}
      >
        <Text>Voltar para o login</Text>
      </Link>
    </FormScreen>
  );
}
