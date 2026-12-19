import { CURRENT_TERMS_VERSION } from "@rastreio/shared";
import { Link } from "expo-router";
import { Fragment } from "react";
import { Text } from "react-native";
import { ContentPage } from "@/components/content-page";
import { ExitToStart } from "@/navigation/exit-to-start";
import { colors, TOUCH_TARGET, type } from "@/theme";
import { TERMS_DELETION_SECTION_TITLE, TERMS_SECTIONS } from "./terms-content";
import { termsVersionLabel } from "./terms-version";

/** Header title; on the web, the tab title. */
const TITLE = "Termos de uso";

const DRAFT_NOTICE =
  "Rascunho não revisado por advogado. O texto ainda vai mudar antes do lançamento.";

/** Body-sized link with a 48 px tall target, as on the login. */
const linkStyle = [
  type.body,
  {
    color: colors.tint,
    minHeight: TOUCH_TARGET,
    lineHeight: TOUCH_TARGET,
  },
];

/**
 * The terms of use and privacy policy (rule 13), open signed in or out (outside both route groups).
 * Still a draft: the version stays "draft", which production refuses.
 */
export function TermsScreen() {
  return (
    <ContentPage title={TITLE}>
      <Text selectable style={[type.body, { color: colors.label }]}>
        {DRAFT_NOTICE}
      </Text>
      <Text selectable style={[type.footnote, { color: colors.secondaryLabel }]}>
        Versão: {termsVersionLabel(CURRENT_TERMS_VERSION)}
      </Text>
      {TERMS_SECTIONS.map(({ title, paragraphs }) => (
        <Fragment key={title}>
          <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
            {title}
          </Text>
          {paragraphs.map((text) => (
            <Text key={text} selectable style={[type.body, { color: colors.label }]}>
              {text}
            </Text>
          ))}
          {title === TERMS_DELETION_SECTION_TITLE ? (
            <Link href="/account-deletion" style={linkStyle}>
              <Text>Como excluir sua conta</Text>
            </Link>
          ) : null}
        </Fragment>
      ))}
      <ExitToStart />
    </ContentPage>
  );
}
