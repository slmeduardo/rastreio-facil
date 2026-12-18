import {
  emailVerificationConfirmSchema,
  VERIFY_EMAIL_ACTION_LABEL,
  VERIFY_EMAIL_PATH,
} from "@rastreio/shared";
import { Link } from "expo-router";
import { Text } from "react-native";
import * as authApi from "@/api/auth-api";
import { messageForError } from "@/api/error-messages";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { Notice } from "@/components/ui/notice";
import { useAuth } from "@/features/auth/auth-context";
import type { AuthState } from "@/features/auth/session-store";
import { useSubmit } from "@/hooks/use-submit";
import { LINK_TEXTS } from "@/links/link-messages";
import { type LinkNext, LinkProblem } from "@/links/link-problem";
import { type LinkOutcome, linkOutcomeFor, linkView } from "@/links/link-view";
import { useLinkOutcome } from "@/links/use-link-outcome";
import { useLinkToken } from "@/links/use-link-token";
import { ExitToStart } from "@/navigation/exit-to-start";
import { colors, type } from "@/theme";
import { emailVerificationOf } from "./email-verification";

/** Header title; on the web, the tab title. */
const TITLE = "Confirmar e-mail";

/** Signed out, the way to a new link: the request route needs a driver's session. */
export const VERIFY_SIGNED_OUT_HINT = "Para pedir outro link, entre no app e abra Minha conta.";

/** Item 6 of the link contract: the page of a link may be opened by someone who did not sign up. */
export const VERIFY_ONLY_IF_YOURS =
  "Só confirme se foi você quem criou uma conta no Rastreio Fácil com este e-mail. Se não foi, feche esta página.";

/** The title and the wallet line of the confirmation warning (AC-03.8). */
export const VERIFY_WARNING_TITLE = "Foi você?";
export const VERIFY_WALLET_LINE = "Confirmar libera o saque da carteira.";

/** Neutral about the account: the link may be of another account than the signed-in one. */
export const VERIFIED_TITLE = "E-mail confirmado";
export const VERIFIED_MESSAGE = "O e-mail deste link foi confirmado. Você já pode voltar.";

/** The `204` ends the flow, whatever the link (a new link may have arrived meanwhile). */
type Verified = { kind: "verified" };

function isVerified(outcome: LinkOutcome | Verified): outcome is Verified {
  return outcome.kind === "verified";
}

/** Only who can ask for a link gets the way to it (the request route is the driver's, signed in). */
function nextOf(state: AuthState): LinkNext {
  if (state.status !== "signedIn") {
    return { kind: "hint", text: VERIFY_SIGNED_OUT_HINT };
  }
  return emailVerificationOf(state.user) === "pending"
    ? { kind: "request", href: "/account" }
    : null;
}

/** The route (`/verify-email`, outside both groups). */
export function VerifyEmailScreen() {
  return <VerifyEmailContent platform={process.env.EXPO_OS} />;
}

/**
 * Confirmar e-mail (plan 0017; rules 3, 2.6 and 13): the page of the email link. The token comes from
 * the capture before the router (`linkTokens`), never from the URL, and is only sent when the person
 * taps the button. The confirmation returns no session, so the page stays and says it worked (item
 * 5 of the contract, adjusted). Nothing is logged.
 *
 * `platform` is `process.env.EXPO_OS`, a prop so the tests cover the web text of "no link".
 */
export function VerifyEmailContent({ platform }: { platform: string | undefined }) {
  const { state } = useAuth();
  const { link, replaced } = useLinkToken(VERIFY_EMAIL_PATH);
  // Above the form's `key`: a new token remounts the form, never this.
  const { outcome, report } = useLinkOutcome(VERIFY_EMAIL_PATH, isVerified);
  const view = linkView({ link, replaced, outcome, isFinal: isVerified });

  switch (view.kind) {
    case "verified":
      return (
        <ContentPage title={TITLE}>
          <Notice tone="success" title={VERIFIED_TITLE} message={VERIFIED_MESSAGE} />
          <Link href="/" dismissTo style={[type.body, { color: colors.tint }]}>
            <Text>Ir para o início</Text>
          </Link>
        </ContentPage>
      );
    case "ready":
      return (
        <VerifyEmailForm
          key={view.token}
          token={view.token}
          replaced={view.replaced}
          onOutcome={report}
        />
      );
    default:
      // Exhaustive: here `view` is exactly a `LinkProblemView`, or `problem={view}` does not compile.
      return (
        <ContentPage title={TITLE}>
          <LinkProblem
            problem={view}
            path={VERIFY_EMAIL_PATH}
            platform={platform}
            next={nextOf(state)}
          />
        </ContentPage>
      );
  }
}

/** Mounted with `key={token}`: a new link starts it over (the error and the submit state). */
function VerifyEmailForm({
  token,
  replaced,
  onOutcome,
}: {
  token: string;
  replaced: boolean;
  onOutcome: (outcome: LinkOutcome | Verified, token: string) => void;
}) {
  const { api, requestRefresh } = useAuth();
  const submit = useSubmit<undefined>();

  /** Keeps running after this form unmounts: `onOutcome` (`useLinkOutcome`) never drops a newer link. */
  async function send(): Promise<void> {
    // The token is already `ready`: the schema only narrows the type.
    const parsed = emailVerificationConfirmSchema.safeParse({ token });
    if (!parsed.success) {
      return;
    }
    const result = await submit.submit(() => authApi.confirmEmailVerification(api, parsed.data));
    if (result === null) {
      return; // already sending or cooling down
    }
    if (result.ok) {
      onOutcome({ kind: "verified" }, token);
      requestRefresh(); // signed in, the account may be this link's (signed out: nothing)
      return;
    }
    // Not about the link (`503`, network, unexpected): the default text, the token stays.
    const linkOutcome = linkOutcomeFor(result.error, token);
    if (linkOutcome !== null) {
      onOutcome(linkOutcome, token);
    }
  }

  const general = submit.error === null ? null : messageForError(submit.error);

  return (
    <ContentPage title={TITLE}>
      {replaced ? <FormAlert message={LINK_TEXTS[VERIFY_EMAIL_PATH].replaced} /> : null}
      <Notice title={VERIFY_WARNING_TITLE} message={VERIFY_ONLY_IF_YOURS} />
      <Text style={[type.body, { color: colors.label }]}>{VERIFY_WALLET_LINE}</Text>
      <FormAlert message={general} />
      <SubmitButton
        label={VERIFY_EMAIL_ACTION_LABEL}
        busyLabel="Confirmando…"
        busy={submit.busy}
        disabled={submit.coolingDown}
        onPress={() => void send()}
      />
      <ExitToStart />
    </ContentPage>
  );
}
