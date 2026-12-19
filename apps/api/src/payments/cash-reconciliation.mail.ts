import { formatCents } from "@rastreio/shared";
import type { MailMessage } from "../mail/mailer.js";

/** The `formatCents` places a non-breaking space; email clients are happier with a plain one. */
export function brlCents(cents: number): string {
  return formatCents(cents).replaceAll("\u00a0", " ");
}

export const CASH_RECONCILIATION_SUBJECT_PREFIX = "Conferência de caixa: falta de";

export function cashReconciliationSubject(shortfallCents: number): string {
  return `${CASH_RECONCILIATION_SUBJECT_PREFIX} ${brlCents(shortfallCents)}`;
}

export interface CashReconciliationReport {
  providerBalanceCents: number;
  shipperCreditsCents: number;
  activeRewardsCents: number;
  pendingCreditCents: number;
  driverBalancesCents: number;
  withdrawalsInFlightCents: number;
  reserveFundCents: number;
  creditMismatches: number;
  shortfallCents: number;
}

/**
 * Notice to the support team when the daily cash reconciliation is not ok (rule 11): plain text in
 * pt-BR, amounts only, no personal data and no link. The same subject as the alert line, with the
 * missing amount repeated in the body and the parts that make up what the platform owes.
 */
export function cashReconciliationMail(to: string, report: CashReconciliationReport): MailMessage {
  const owed =
    report.shipperCreditsCents +
    report.activeRewardsCents +
    report.pendingCreditCents +
    report.driverBalancesCents +
    report.withdrawalsInFlightCents +
    report.reserveFundCents;
  return {
    to,
    subject: cashReconciliationSubject(report.shortfallCents),
    text: [
      `A conferência de caixa encontrou uma falta de ${brlCents(report.shortfallCents)}.`,
      "Os saques de motoristas ficam pausados até uma conferência sem falta. Cargas e créditos seguem normais.",
      "",
      `Saldo do provedor: ${brlCents(report.providerBalanceCents)}`,
      `Devido pela plataforma: ${brlCents(owed)}`,
      `Créditos dos embarcadores: ${brlCents(report.shipperCreditsCents)}`,
      `Prêmios de cargas ativas: ${brlCents(report.activeRewardsCents)}`,
      `Créditos em cargas aguardando pagamento: ${brlCents(report.pendingCreditCents)}`,
      `Saldo dos motoristas: ${brlCents(report.driverBalancesCents)}`,
      `Saques em andamento: ${brlCents(report.withdrawalsInFlightCents)}`,
      `Fundo de reserva: ${brlCents(report.reserveFundCents)}`,
      `Créditos que não batem com o livro: ${report.creditMismatches}`,
    ].join("\n"),
  };
}
