import { RESET_PASSWORD_PATH, VERIFY_EMAIL_PATH } from "@rastreio/shared";
import { INVALID_TOKEN_MESSAGE } from "@/api/error-messages";
import {
  LINK_INVALID_MESSAGE,
  LINK_MALFORMED_MESSAGE,
  LINK_TEXTS,
  LINK_TOO_MANY_ATTEMPTS,
  noLinkMessage,
} from "./link-messages";

// The owner of the literals: the screens and `messageForError` compare with the constants.

const WEB =
  "Não encontramos o link nesta página. Abra de novo o link que enviamos por e-mail (recarregar a página não basta). Se ele venceu, peça outro.";
const RESET_PHONE =
  "Abra o link do e-mail no navegador do celular. Depois, entre no app com a senha nova.";
const VERIFY_PHONE = "Abra o link do e-mail no navegador do celular.";

describe("link messages", () => {
  it.each([
    [RESET_PASSWORD_PATH, "web", WEB],
    [RESET_PASSWORD_PATH, "ios", RESET_PHONE],
    [RESET_PASSWORD_PATH, "android", RESET_PHONE],
    [RESET_PASSWORD_PATH, undefined, RESET_PHONE],
    [VERIFY_EMAIL_PATH, "web", WEB],
    [VERIFY_EMAIL_PATH, "ios", VERIFY_PHONE],
    [VERIFY_EMAIL_PATH, "android", VERIFY_PHONE],
    [VERIFY_EMAIL_PATH, undefined, VERIFY_PHONE],
  ] as const)("noLinkMessage on %s, %p", (path, platform, expected) => {
    expect(noLinkMessage(platform, path)).toBe(expected);
  });

  it.each([
    [
      RESET_PASSWORD_PATH,
      "O link desta página mudou. Só crie a senha se você acabou de abrir outro link do nosso e-mail.",
    ],
    [
      VERIFY_EMAIL_PATH,
      "O link desta página mudou. Só confirme se você acabou de abrir outro link do nosso e-mail.",
    ],
  ] as const)("the replaced link text of %s", (path, expected) => {
    expect(LINK_TEXTS[path].replaced).toBe(expected);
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
  ])("%s", (actual, expected) => {
    expect(actual).toBe(expected);
  });

  it("the invalid link text is the one of messageForError (owned by api/)", () => {
    expect(LINK_INVALID_MESSAGE).toBe(INVALID_TOKEN_MESSAGE);
  });
});
