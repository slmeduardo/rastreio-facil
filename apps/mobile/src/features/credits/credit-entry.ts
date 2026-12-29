import { formatCents, type ShipperCredits } from "@rastreio/shared";
import { cityOf } from "@/features/load/load-name";
import { formatDateTime } from "@/features/load/load-timeline";

type CreditEntry = ShipperCredits["entries"][number];

export type CreditEntryViewInput = Pick<CreditEntry, "kind" | "amountCents" | "createdAt" | "load">;

export type CreditEntryView = {
  label: string;
  amount: string;
  detail: string;
};

export const CREDIT_ENTRY_LABELS: Record<CreditEntry["kind"], string> = {
  cancelled: "Carga cancelada",
  code_expired: "Código vencido",
  applied_to_load: "Usado em carga",
  released_from_load: "Devolvido de carga",
  account_deleted_forfeit: "Conta excluída",
  refunded: "Devolvido por Pix",
  reserve_credit: "Crédito do fundo de reserva",
};

function loadTitle(load: NonNullable<CreditEntry["load"]>): string {
  return load.name !== null && load.name !== ""
    ? load.name
    : `${cityOf(load.pickupAddress)} → ${cityOf(load.dropoffAddress)}`;
}

/** The texts of a credit movement: label, signed amount and detail line. */
export function creditEntryView(entry: CreditEntryViewInput): CreditEntryView {
  const date = formatDateTime(entry.createdAt);
  return {
    label: CREDIT_ENTRY_LABELS[entry.kind],
    amount:
      entry.amountCents < 0
        ? `−${formatCents(Math.abs(entry.amountCents))}`
        : `+${formatCents(entry.amountCents)}`,
    detail: entry.load === null ? date : `${loadTitle(entry.load)} · ${date}`,
  };
}
