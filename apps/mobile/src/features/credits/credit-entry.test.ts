import { formatCents, type ShipperCredits } from "@rastreio/shared";
import { formatDateTime } from "@/features/load/load-timeline";
import { CREDIT_ENTRY_LABELS, creditEntryView } from "./credit-entry";

type CreditEntry = ShipperCredits["entries"][number];

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const CREATED_AT = "2026-12-07T18:05:00.000Z";
const PICKUP = "Avenida Paulista, 1000 - São Paulo, SP";
const DROPOFF = "Porto de Santos - Santos, SP";

const NAMED_LOAD = {
  id: LOAD_ID,
  name: "Carga Alfa",
  pickupAddress: PICKUP,
  dropoffAddress: DROPOFF,
};

const UNNAMED_LOAD = { ...NAMED_LOAD, name: null };

function makeEntry(overrides: Partial<CreditEntry> = {}): CreditEntry {
  return {
    id: "2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e",
    kind: "cancelled",
    amountCents: 1500,
    createdAt: CREATED_AT,
    load: null,
    ...overrides,
  };
}

describe("AC-04.14 — Créditos: movimentos", () => {
  it("AC-04.14 CREDIT_ENTRY_LABELS tem os rótulos fixos dos movimentos", () => {
    expect(CREDIT_ENTRY_LABELS.cancelled).toBe("Carga cancelada");
    expect(CREDIT_ENTRY_LABELS.code_expired).toBe("Código vencido");
    expect(CREDIT_ENTRY_LABELS.applied_to_load).toBe("Usado em carga");
    expect(CREDIT_ENTRY_LABELS.released_from_load).toBe("Devolvido de carga");
    expect(CREDIT_ENTRY_LABELS.account_deleted_forfeit).toBe("Conta excluída");
    expect(CREDIT_ENTRY_LABELS.refunded).toBe("Devolvido por Pix");
    expect(CREDIT_ENTRY_LABELS.reserve_credit).toBe("Crédito do fundo de reserva");
  });

  it("AC-04.14 creditEntryView usa o rótulo do tipo do movimento", () => {
    const kinds = [
      "cancelled",
      "code_expired",
      "applied_to_load",
      "released_from_load",
      "account_deleted_forfeit",
      "refunded",
      "reserve_credit",
    ] as const;
    for (const kind of kinds) {
      expect(creditEntryView(makeEntry({ kind })).label).toBe(CREDIT_ENTRY_LABELS[kind]);
    }
  });

  it("AC-04.14 creditEntryView mostra o sinal e o valor em reais", () => {
    const credited = creditEntryView(makeEntry({ kind: "cancelled", amountCents: 1500 }));
    expect(credited.amount).toBe(`+${formatCents(1500)}`);
    expect(creditEntryView(makeEntry({ amountCents: 700 })).amount).toBe(`+${formatCents(700)}`);

    const debited = creditEntryView(makeEntry({ kind: "applied_to_load", amountCents: -1500 }));
    expect(debited.amount).toBe(`−${formatCents(1500)}`);
    expect(debited.amount.startsWith("\u2212")).toBe(true);
    expect(debited.amount.startsWith("-")).toBe(false);
  });

  it("AC-04.14 creditEntryView traz o nome da carga, ou a rota, e a data no detalhe", () => {
    const named = creditEntryView(makeEntry({ load: NAMED_LOAD }));
    expect(named.detail).toBe(`Carga Alfa · ${formatDateTime(CREATED_AT)}`);

    const unnamed = creditEntryView(makeEntry({ load: UNNAMED_LOAD }));
    expect(unnamed.detail).toBe(`São Paulo → Santos · ${formatDateTime(CREATED_AT)}`);
  });

  it("AC-04.14 creditEntryView sem carga mostra só a data no detalhe", () => {
    const view = creditEntryView(makeEntry({ load: null }));
    expect(view.detail).toBe(formatDateTime(CREATED_AT));
    expect(view.detail).not.toContain(" · ");
  });
});
