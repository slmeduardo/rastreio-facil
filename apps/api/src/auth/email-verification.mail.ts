import type { UserRole } from "@rastreio/shared";
import type { MailMessage } from "../mail/mailer.js";
import { EMAIL_TOKEN_TTL_MINUTES } from "./auth.constants.js";

export const EMAIL_VERIFICATION_SUBJECT = "Confirme seu e-mail no Rastreio Fácil";

export const ROLE_LABEL: Record<UserRole, string> = { driver: "motorista", shipper: "embarcador" };

/** `dd/mm/aaaa` in the São Paulo time zone ([A CONFIRMAR], plan 0006 "Em aberto" 1). */
const SIGNUP_DATE = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
});

export interface VerifiedAccount {
  role: UserRole;
  createdAt: Date;
}

/**
 * The email verification email (decision 8 of plan 0006): pt-BR, plain text. It says which account
 * it confirms (role and signup date) and asks "não confirme" when it was not the reader: whoever had
 * the email used by someone else does not hand them, in a distracted click, a requirement of the
 * withdrawal. No personal data besides the link, the role and the date; the deadline comes from the
 * same constant as the database.
 */
export function emailVerificationMail(
  to: string,
  link: string,
  { role, createdAt }: VerifiedAccount,
): MailMessage {
  const hours = EMAIL_TOKEN_TTL_MINUTES.email_verification / 60;
  return {
    to,
    subject: EMAIL_VERIFICATION_SUBJECT,
    text: [
      `Uma conta de ${ROLE_LABEL[role]} foi criada no Rastreio Fácil com este e-mail em ${SIGNUP_DATE.format(createdAt)}.`,
      "",
      `Se foi você, confirme o e-mail para poder sacar seus prêmios. Abra o link abaixo em até ${hours} horas e toque em "confirmar e-mail":`,
      "",
      link,
      "",
      "Se não foi você, não confirme: apenas ignore este e-mail. A conta não poderá sacar.",
    ].join("\n"),
  };
}
