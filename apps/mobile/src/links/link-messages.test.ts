import {
  LINK_INVALID_MESSAGE,
  LINK_MALFORMED_MESSAGE,
  LINK_REPLACED_MESSAGE,
  LINK_TOO_MANY_ATTEMPTS,
  noLinkMessage,
} from "./link-messages";

// The owner of the literals: the screens and `messageForError` compare with the constants.

const PHONE =
  "Abra o link do e-mail no navegador do celular. Depois, entre no app com a senha nova.";

describe("link messages", () => {
  it.each([
    [
      "web",
      "Não encontramos o link nesta página. Abra de novo o link que enviamos por e-mail (recarregar a página não basta). Se ele venceu, peça outro.",
    ],
    ["ios", PHONE],
    ["android", PHONE],
    [undefined, PHONE],
  ])("noLinkMessage(%p)", (platform, expected) => {
    expect(noLinkMessage(platform)).toBe(expected);
  });

  it.each([
    [
      LINK_MALFORMED_MESSAGE,
      "O link veio incompleto. Abra o link inteiro do e-mail ou peça um novo.",
    ],
    [
      LINK_INVALID_MESSAGE,
      "Este link não vale mais: já foi usado, venceu ou veio incompleto. Peça um novo.",
    ],
    [
      LINK_TOO_MANY_ATTEMPTS,
      "Link inválido ou muitas tentativas. Tente de novo {wait} ou peça um link novo.",
    ],
    [
      LINK_REPLACED_MESSAGE,
      "O link desta página mudou. Só crie a senha se você acabou de abrir outro link do nosso e-mail.",
    ],
  ])("%s", (actual, expected) => {
    expect(actual).toBe(expected);
  });
});
