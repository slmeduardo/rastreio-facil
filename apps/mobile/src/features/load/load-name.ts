import type { Load } from "@rastreio/shared";

/** The city of an address: after the last " - ", without the UF (", SP"). */
export function cityOf(address: string): string {
  const separator = address.lastIndexOf(" - ");
  if (separator === -1) {
    return address;
  }
  return address
    .slice(separator + 3)
    .replace(/,\s*[A-Z]{2}$/, "")
    .trim();
}

/** "São Paulo → Curitiba". */
export function routeLabel(load: Pick<Load, "pickup" | "dropoff">): string {
  return `${cityOf(load.pickup.address)} → ${cityOf(load.dropoff.address)}`;
}

/** The load name, or the route when it has none. */
export function loadTitle(load: Pick<Load, "name" | "pickup" | "dropoff">): string {
  return load.name !== null && load.name !== "" ? load.name : routeLabel(load);
}
