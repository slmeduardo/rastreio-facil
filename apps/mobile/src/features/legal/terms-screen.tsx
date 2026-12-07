import { CURRENT_TERMS_VERSION } from "@rastreio/shared";
import { Text } from "react-native";
import { ContentPage } from "@/components/content-page";
import { ExitToStart } from "@/navigation/exit-to-start";
import { colors, type } from "@/theme";
import { termsVersionLabel } from "./terms-version";

/** Header title; on the web, the tab title. */
const TITLE = "Termos de uso";

/**
 * The terms of use and privacy policy (rule 13), open signed in or out (outside both route groups).
 * Provisional until plan 0027 publishes the text: legal text is never improvised here.
 */
export function TermsScreen() {
  return (
    <ContentPage title={TITLE}>
      <Text selectable style={[type.body, { color: colors.label }]}>
        Os termos de uso e a política de privacidade serão publicados antes do lançamento.
      </Text>
      <Text selectable style={[type.footnote, { color: colors.secondaryLabel }]}>
        Versão: {termsVersionLabel(CURRENT_TERMS_VERSION)}
      </Text>
      <ExitToStart />
    </ContentPage>
  );
}
