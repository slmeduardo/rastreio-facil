import type { Load } from "@rastreio/shared";

const STATUS: Record<Exclude<Load["status"], "closed">, string> = {
  awaiting_payment: "Aguardando pagamento",
  payment_expired: "Pix vencido",
  paid: "Paga",
  linked: "Motorista vinculado",
  tracking: "Em rastreio",
};

const OUTCOME: Record<NonNullable<Load["outcome"]>, string> = {
  completed: "Concluída",
  cancelled: "Cancelada",
  code_expired: "Código vencido",
  low_coverage: "Encerrada com cobertura baixa",
  unproven_delivery: "Entrega não comprovada",
};

export function loadStatusLabel({
  status,
  outcome,
  shipperClosedAt,
}: Pick<Load, "status" | "outcome" | "shipperClosedAt">): string {
  if (status === "tracking" && shipperClosedAt !== undefined) {
    return "Resultado em análise";
  }
  if (status !== "closed") {
    return STATUS[status];
  }
  return outcome === null ? "Encerrada" : OUTCOME[outcome];
}
