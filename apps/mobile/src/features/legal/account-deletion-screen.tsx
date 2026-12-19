import { Text, View } from "react-native";
import { ContentPage } from "@/components/content-page";
import { LinkButton } from "@/components/link-button";
import { ExitToStart } from "@/navigation/exit-to-start";
import { colors, spacing, type } from "@/theme";
import { ACCOUNT_DELETION_TEXT } from "./terms-content";

/** Header title; on the web, the tab title. */
export const ACCOUNT_DELETION_TITLE = "Excluir sua conta do Rastreio Fácil";

export const SIGNED_OUT_LABEL = "Entrar e excluir a conta";
export const SIGNED_IN_LABEL = "Ir para a exclusão";

const APP_STEP = "No app: entre na sua conta e abra Conta → Excluir conta.";
const SITE_STEP = "No site: entre na sua conta e toque no botão abaixo.";
const FORGOT_PASSWORD =
  'Perdeu a senha? Use "Esqueci a senha" na tela de entrada e depois exclua a conta.';
const ERASED_TITLE = "O que é apagado";
const KEPT_TITLE = "O que fica";

function Section({ title, paragraphs }: { title: string; paragraphs: readonly string[] }) {
  return (
    <View style={{ gap: spacing.xs }}>
      <Text accessibilityRole="header" aria-level={2} style={[type.title, { color: colors.label }]}>
        {title}
      </Text>
      {paragraphs.map((text) => (
        <Text key={text} selectable style={[type.body, { color: colors.label }]}>
          {text}
        </Text>
      ))}
    </View>
  );
}

/**
 * The public account deletion page (part 19): open signed in or out, outside both route groups.
 * It explains how to delete the account in the app and on the site, and shows the same deletion
 * text as the terms (`ACCOUNT_DELETION_TEXT`). Signed out, the button goes to the login with
 * `?next=delete-account`, and the login lands on the delete account screen after signing in.
 * Signed in, it opens the delete account screen directly. The route wrapper passes `signedIn`
 * because `features/legal` does not depend on `features/auth`.
 */
export function AccountDeletionScreen({ signedIn }: { signedIn: boolean }) {
  return (
    <ContentPage title={ACCOUNT_DELETION_TITLE}>
      <Text selectable style={[type.body, { color: colors.label }]}>
        {ACCOUNT_DELETION_TEXT.requirements}
      </Text>
      <View style={{ gap: spacing.xs }}>
        <Text selectable style={[type.body, { color: colors.label }]}>
          {APP_STEP}
        </Text>
        <Text selectable style={[type.body, { color: colors.label }]}>
          {SITE_STEP}
        </Text>
      </View>
      <Section
        title={ERASED_TITLE}
        paragraphs={[ACCOUNT_DELETION_TEXT.erased, ACCOUNT_DELETION_TEXT.pix]}
      />
      <Section title={KEPT_TITLE} paragraphs={[ACCOUNT_DELETION_TEXT.kept]} />
      <Text selectable style={[type.body, { color: colors.label }]}>
        {ACCOUNT_DELETION_TEXT.exportData}
      </Text>
      <Text selectable style={[type.body, { color: colors.label }]}>
        {FORGOT_PASSWORD}
      </Text>
      {signedIn ? (
        <LinkButton href="/delete-account" label={SIGNED_IN_LABEL} />
      ) : (
        <LinkButton
          href={{ pathname: "/login", params: { next: "delete-account" } }}
          label={SIGNED_OUT_LABEL}
        />
      )}
      <ExitToStart />
    </ContentPage>
  );
}
