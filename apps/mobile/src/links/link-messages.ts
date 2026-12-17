// The texts of the link screens (plan 0015): pure, the owner of the literals
// (link-messages.test.ts). `src/api/error-messages.ts` reads the invalid link text from here.

/** The link is not on the page (a reload, or the path opened without the link). */
export function noLinkMessage(platform: string | undefined): string {
  return platform === "web"
    ? "Não encontramos o link nesta página. Abra de novo o link que enviamos por e-mail (recarregar a página não basta). Se ele venceu, peça outro."
    : "Abra o link do e-mail no navegador do celular. Depois, entre no app com a senha nova.";
}

/** The token is not in the token format: the email client cut the link. */
export const LINK_MALFORMED_MESSAGE =
  "O link veio incompleto. Abra o link inteiro do e-mail ou peça um novo.";

/** `400 invalid_token`, also the default text of the code (`messageForError`). */
export const LINK_INVALID_MESSAGE =
  "Este link não vale mais: já foi usado, venceu ou veio incompleto. Peça um novo.";

/** The `too_many_attempts` override of a link confirmation; "{wait}" as in `messageForError`. */
export const LINK_TOO_MANY_ATTEMPTS =
  "Link inválido ou muitas tentativas. Tente de novo {wait} ou peça um link novo.";

/** Another link arrived at the open screen: asks to check where it came from. */
export const LINK_REPLACED_MESSAGE =
  "O link desta página mudou. Só crie a senha se você acabou de abrir outro link do nosso e-mail.";
