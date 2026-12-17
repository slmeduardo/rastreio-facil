import type { MailMessage } from "../mail/mailer.js";

export const ACCOUNT_DELETION_SUBJECT = "Sua conta no Rastreio Fácil foi excluída";

/** Last sentence without `SUPPORT_EMAIL` (development and tests only: production requires it). */
export const SUPPORT_FALLBACK = "nos avise pelo endereço de suporte publicado nos termos de uso.";

/** `dd/mm/aaaa` in the São Paulo time zone, as in the email verification email. */
const DELETION_DATE = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
});

/**
 * The notice sent to the old address after the deletion (decision 6 of plan 0008): pt-BR, plain
 * text. Only the date (no time and no role: the exact time equals `deleted_at` and would tie the
 * message to the pseudonymous row), no link (no token exists, and a link in a "deleted account" email
 * is phishing bait), and the support address for whoever did not ask for it. It does not say "reply
 * to this email": `MailMessage` has no Reply-To.
 */
export function accountDeletionMail(
  to: string,
  deletedAt: Date,
  supportEmail: string | undefined,
): MailMessage {
  const warn = supportEmail === undefined ? SUPPORT_FALLBACK : `nos avise em ${supportEmail}.`;
  return {
    to,
    subject: ACCOUNT_DELETION_SUBJECT,
    text: [
      `Sua conta no Rastreio Fácil foi excluída em ${DELETION_DATE.format(deletedAt)}. Não é possível reativá-la. Você pode criar uma conta nova com este e-mail quando quiser.`,
      "",
      `Se não foi você: troque a senha do seu e-mail e ${warn}`,
    ].join("\n"),
  };
}
