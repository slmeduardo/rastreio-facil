import type { Load } from "@rastreio/shared";
import { correctedNow } from "@/api/server-clock";

/** True once a load in tracking has passed its `trackingEndsAt` (section 6.4). */
export function trackingExpired(
  load: Pick<Load, "status" | "trackingEndsAt">,
  now = correctedNow(),
): boolean {
  if (load.status !== "tracking" || load.trackingEndsAt === undefined) return false;
  const endsAt = Date.parse(load.trackingEndsAt);
  return Number.isFinite(endsAt) && now >= endsAt;
}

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
  low_coverage: "Encerrada sem prêmio (regra anterior)",
  unproven_delivery: "Entrega não comprovada",
};

export function loadStatusLabel({
  status,
  outcome,
  closedBy,
  pix,
}: Pick<Load, "status" | "outcome" | "closedBy"> & Partial<Pick<Load, "pix">>): string {
  if (status !== "closed") {
    return STATUS[status];
  }
  if (outcome === null) {
    return "Encerrada";
  }
  if (outcome === "completed" && closedBy === "shipper") {
    return "Encerrada por você";
  }
  if (outcome === "cancelled" && pix?.returned === true) {
    return "Cancelada: o Pix foi devolvido pelo banco.";
  }
  return OUTCOME[outcome];
}
