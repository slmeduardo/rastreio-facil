import { describe, expect, it } from "vitest";
import {
  brlCents,
  CASH_RECONCILIATION_SUBJECT_PREFIX,
  cashReconciliationMail,
  cashReconciliationSubject,
} from "./cash-reconciliation.mail.js";

const TO = "suporte@example.com";
const REPORT = {
  providerBalanceCents: 500,
  shipperCreditsCents: 1500,
  activeRewardsCents: 700,
  pendingCreditCents: 200,
  driverBalancesCents: 1400,
  withdrawalsInFlightCents: 700,
  reserveFundCents: 80,
  creditMismatches: 0,
  shortfallCents: 3980,
};

describe("cashReconciliationMail", () => {
  it("uses the shortfall in the subject and in the body", () => {
    expect(cashReconciliationSubject(3980)).toBe("Conferência de caixa: falta de R$ 39,80");
    const mail = cashReconciliationMail(TO, REPORT);
    expect(mail.to).toBe(TO);
    expect(mail.subject).toBe(cashReconciliationSubject(REPORT.shortfallCents));
    expect(mail.subject.startsWith(CASH_RECONCILIATION_SUBJECT_PREFIX)).toBe(true);
    expect(mail.text).toContain("A conferência de caixa encontrou uma falta de R$ 39,80.");
    expect(mail.text).toContain("Os saques de motoristas ficam pausados");
  });

  it("shows how much the provider holds against what the platform owes", () => {
    const { text } = cashReconciliationMail(TO, REPORT);
    expect(text).toContain("Saldo do provedor: R$ 5,00");
    expect(text).toContain("Devido pela plataforma: R$ 45,80");
    expect(text).toContain("Créditos dos embarcadores: R$ 15,00");
    expect(text).toContain("Prêmios de cargas ativas: R$ 7,00");
    expect(text).toContain("Créditos em cargas aguardando pagamento: R$ 2,00");
    expect(text).toContain("Saldo dos motoristas: R$ 14,00");
    expect(text).toContain("Saques em andamento: R$ 7,00");
    expect(text).toContain("Fundo de reserva: R$ 0,80");
    expect(text).toContain("Créditos que não batem com o livro: 0");
  });

  it("has no link and no personal data", () => {
    const { text } = cashReconciliationMail(TO, REPORT);
    expect(text).not.toContain("http");
    expect(text).not.toContain("@");
  });

  it("formats cents with a plain space", () => {
    expect(brlCents(80)).toBe("R$ 0,80");
    expect(brlCents(3980)).not.toContain("\u00a0");
  });
});
