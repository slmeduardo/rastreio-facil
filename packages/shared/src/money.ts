const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Formats integer cents as Brazilian Real, e.g. 700 -> "R$ 7,00". */
export function formatCents(cents: number): string {
  return brl.format(cents / 100);
}
