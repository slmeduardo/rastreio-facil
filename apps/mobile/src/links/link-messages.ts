import { type LinkTokenPath, RESET_PASSWORD_PATH, VERIFY_EMAIL_PATH } from "@rastreio/shared";
import { INVALID_TOKEN_MESSAGE } from "@/api/error-messages";

// The texts of the link screens (plans 0015 and 0017): pure, the owner of the literals
// (link-messages.test.ts), except the invalid link text, owned by `src/api/error-messages.ts`.

/**
 * The texts that change with the path. A path added to `LINK_TOKEN_PATHS` breaks the typecheck
 * until it gets its texts.
 */
export const LINK_TEXTS: Record<LinkTokenPath, { noLinkNative: string; replaced: string }> = {
  [RESET_PASSWORD_PATH]: {
    noLinkNative:
      "Abra o link do e-mail no navegador do celular. Depois, entre no app com a senha nova.",
    replaced:
      "O link desta página mudou. Só crie a senha se você acabou de abrir outro link do nosso e-mail.",
  },
  [VERIFY_EMAIL_PATH]: {
    noLinkNative: "Abra o link do e-mail no navegador do celular.",
    replaced:
      "O link desta página mudou. Só confirme se você acabou de abrir outro link do nosso e-mail.",
  },
};

/**
 * The link is not on the page (a reload, or the path opened without the link). The web text is the
 * same for every path: reloading loses the token.
 */
export function noLinkMessage(platform: string | undefined, path: LinkTokenPath): string {
  return platform === "web"
    ? "Não encontramos o link nesta página. Abra de novo o link que enviamos por e-mail (recarregar a página não basta). Se ele venceu, peça outro."
    : LINK_TEXTS[path].noLinkNative;
}

/** The token is not in the token format: the email client cut the link. */
export const LINK_MALFORMED_MESSAGE =
  "O link veio incompleto. Abra o link inteiro do e-mail ou peça um novo.";

/** `400 invalid_token`, also the default text of the code (`messageForError`). */
export const LINK_INVALID_MESSAGE = INVALID_TOKEN_MESSAGE;

/** The `too_many_attempts` override of a link confirmation; "{wait}" as in `messageForError`. */
export const LINK_TOO_MANY_ATTEMPTS =
  "Link inválido ou muitas tentativas. Tente de novo {wait} ou peça um link novo.";
