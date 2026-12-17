import type { MailMessage } from "../mail/mailer.js";
import { EMAIL_TOKEN_TTL_MINUTES } from "./auth.constants.js";

export const PASSWORD_RESET_SUBJECT = "Redefinir sua senha do Rastreio Fácil";

/**
 * The password reset email (decision 12 of plan 0005): pt-BR, plain text, no personal data besides
 * the link. The deadline in the text comes from the same constant as the database.
 */
export function passwordResetMail(to: string, link: string): MailMessage {
  const minutes = EMAIL_TOKEN_TTL_MINUTES.password_reset;
  return {
    to,
    subject: PASSWORD_RESET_SUBJECT,
    text: [
      "Recebemos um pedido para criar uma nova senha na sua conta do Rastreio Fácil.",
      `Abra o link abaixo em até ${minutes} minutos:`,
      "",
      link,
      "",
      "Se não foi você, ignore este e-mail: sua senha continua a mesma.",
    ].join("\n"),
  };
}
