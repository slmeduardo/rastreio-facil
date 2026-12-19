import type { MailMessage } from "../mail/mailer.js";
import { ADMIN_CODE_TTL_MINUTES } from "./admin.constants.js";

/** Never put the code in the subject: mail clients show it in notifications. */
export const ADMIN_LOGIN_CODE_SUBJECT = "Seu código do painel";

/** The support panel sign-in code email: pt-BR, plain text, code only in the body. */
export function adminLoginCodeMail(to: string, code: string): MailMessage {
  return {
    to,
    subject: ADMIN_LOGIN_CODE_SUBJECT,
    text: [
      "Use este código para entrar no painel do suporte:",
      "",
      code,
      "",
      `O código vale por ${ADMIN_CODE_TTL_MINUTES} minutos e só pode ser usado uma vez.`,
      "Se não foi você, ignore este e-mail e confira a segurança da conta.",
    ].join("\n"),
  };
}
