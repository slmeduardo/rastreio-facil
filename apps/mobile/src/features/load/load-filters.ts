import type { Load } from "@rastreio/shared";

export type LoadListKind = "active" | "history";
export type ActiveChip = "all" | "awaiting_payment" | "waiting_driver" | "tracking";
export type HistoryChip = "all" | "delivered" | "cancelled" | "other";

export const LOAD_CHIPS: {
  readonly active: readonly { id: ActiveChip; label: string }[];
  readonly history: readonly { id: HistoryChip; label: string }[];
} = {
  active: [
    { id: "all", label: "Todas" },
    { id: "awaiting_payment", label: "Aguardando Pix" },
    { id: "waiting_driver", label: "Esperando motorista" },
    { id: "tracking", label: "Em rastreio" },
  ],
  history: [
    { id: "all", label: "Todas" },
    { id: "delivered", label: "Entregues" },
    { id: "cancelled", label: "Canceladas" },
    { id: "other", label: "Outras" },
  ],
};

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const isActive = (load: Load) => load.status !== "closed" && load.status !== "payment_expired";

function matchesChip(load: Load, kind: LoadListKind, chip: string): boolean {
  if (chip === "all") {
    return true;
  }
  if (kind === "active") {
    switch (chip) {
      case "awaiting_payment":
        return load.status === "awaiting_payment";
      case "waiting_driver":
        return load.status === "paid" || load.status === "linked";
      case "tracking":
        return load.status === "tracking";
      default:
        return true;
    }
  }
  switch (chip) {
    case "delivered":
      return load.status === "closed" && load.outcome === "completed";
    case "cancelled":
      return load.outcome === "cancelled";
    case "other":
      return (
        load.status === "payment_expired" ||
        (load.status === "closed" && load.outcome !== "completed" && load.outcome !== "cancelled")
      );
    default:
      return true;
  }
}

/** Applies the phase chip and the accent-insensitive search, keeping the received order. */
export function filterLoads(
  loads: readonly Load[],
  kind: LoadListKind,
  chip: string,
  query: string,
): Load[] {
  const needle = normalize(query.trim());
  return loads.filter((load) => {
    if (kind === "active" && !isActive(load)) {
      return false;
    }
    if (!matchesChip(load, kind, chip)) {
      return false;
    }
    if (needle === "") {
      return true;
    }
    return [load.name ?? "", load.pickup.address, load.dropoff.address].some((text) =>
      normalize(text).includes(needle),
    );
  });
}
