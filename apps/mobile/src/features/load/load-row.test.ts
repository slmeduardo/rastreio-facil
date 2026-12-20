import type { Load, LoadLive } from "@rastreio/shared";
import { formatCents } from "@rastreio/shared";
import { cityOf, loadTitle, routeLabel } from "./load-name";
import { formatClock, formatKm, loadRowView } from "./load-row";
import { loadStatusLabel } from "./load-status";

const PICKUP = { address: "Avenida Paulista, 1000 - São Paulo, SP", lat: -23.5, lng: -46.6 };
const DROPOFF = { address: "Porto de Santos - Santos, SP", lat: -23.9, lng: -46.3 };

function makeLoad(overrides: Partial<Load> = {}): Load {
  return {
    id: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
    status: "paid",
    outcome: null,
    name: null,
    priceCents: 1500,
    creditAppliedCents: 0,
    pickup: PICKUP,
    dropoff: DROPOFF,
    createdAt: "2026-12-07T12:00:00.000Z",
    paidAt: "2026-12-07T12:05:00.000Z",
    code: null,
    pix: null,
    timeline: [],
    live: null,
    driverFirstName: null,
    ...overrides,
  };
}

function makeLive(overrides: Partial<LoadLive> = {}): LoadLive {
  return {
    remainingKm: 152,
    coveragePercent: 60,
    lastSignalAt: "2026-12-07T17:02:00.000Z",
    quietSince: null,
    stoppedSince: null,
    ...overrides,
  };
}

function makePix(expiresAt: string): NonNullable<Load["pix"]> {
  return {
    status: "pending",
    baseCents: 1500,
    feeCents: 15,
    totalCents: 1515,
    copyPasteCode: "000201-fake-code",
    expiresAt,
    returned: false,
  };
}

describe("AC-04.1 — Linha da lista", () => {
  it("AC-04.1 formata a cidade, a rota e o título com e sem nome", () => {
    expect(cityOf("Avenida Paulista, 1000 - São Paulo, SP")).toBe("São Paulo");
    expect(cityOf("Porto de Santos - Santos, SP")).toBe("Santos");
    expect(cityOf("Rua XV de Novembro, 500 - Centro - Curitiba, PR")).toBe("Curitiba");
    expect(cityOf("Porto de Santos")).toBe("Porto de Santos");

    const load = makeLoad();
    expect(routeLabel(load)).toBe("São Paulo → Santos");
    expect(loadTitle(load)).toBe("São Paulo → Santos");
    expect(loadTitle({ ...load, name: "NF 4821" })).toBe("NF 4821");
  });

  it("AC-04.1 formata km inteiro a partir de 10 e com uma casa abaixo de 10", () => {
    expect(formatKm(152)).toBe("152 km");
    expect(formatKm(3.2)).toBe("3,2 km");
  });

  it("AC-04.1 Aguardando pagamento mostra total do Pix e vencimento", () => {
    const expiresAt = "2026-12-07T12:30:00.000Z";
    const row = loadRowView(
      makeLoad({
        status: "awaiting_payment",
        paidAt: null,
        code: null,
        pix: makePix(expiresAt),
      }),
    );

    expect(row.code ?? null).toBeNull();
    expect(row.title).toBe("São Paulo → Santos");
    expect(row.detail).toBe("Aguardando Pix");
    expect(row.figure).toBe(formatCents(1515));
    expect(row.figureNote).toBe(`vence ${formatClock(expiresAt)}`);
    expect(row.quiet).toBe(false);
  });

  it("AC-04.1 Pix vencido é cinza e não tem número nem nota", () => {
    const row = loadRowView(
      makeLoad({
        status: "payment_expired",
        paidAt: null,
        code: null,
        pix: { ...makePix("2026-12-07T12:30:00.000Z"), status: "expired" },
      }),
    );

    expect(row.code ?? null).toBeNull();
    expect(row.detail).toBe("Pix vencido");
    expect(row.figure).toBe("—");
    expect(row.figureNote).toBeNull();
    expect(row.quiet).toBe(true);
  });

  it("AC-04.1 Paga com código mostra o código em três grupos", () => {
    const row = loadRowView(makeLoad({ status: "paid", code: "K7PM4QXR9TWD", pix: null }));

    expect(row.code).toBe("K7PM 4QXR 9TWD");
    expect(row.title).toBe("São Paulo → Santos");
    expect(row.detail).toBe("Esperando motorista");
    expect(row.figure).toBe("—");
    expect(row.figureNote).toBe("sem motorista");
    expect(row.quiet).toBe(true);
  });

  it("AC-04.1 Paga sem código disponível não mostra código nem nota", () => {
    const row = loadRowView(makeLoad({ status: "paid", code: null, pix: null }));

    expect(row.code ?? null).toBeNull();
    expect(row.detail).toBe("Sem código disponível");
    expect(row.figure).toBe("—");
    expect(row.figureNote).toBeNull();
    expect(row.quiet).toBe(true);
  });

  it("AC-04.1 Motorista vinculado aguarda o rastreio em cinza", () => {
    const row = loadRowView(makeLoad({ status: "linked", code: null, pix: null }));

    expect(row.detail).toBe("Motorista vinculado");
    expect(row.figure).toBe("—");
    expect(row.figureNote).toBe("aguardando rastreio");
    expect(row.quiet).toBe(true);
  });

  it("AC-04.1 Em rastreio com sinal mostra a posição e os km aproximados", () => {
    const lastSignalAt = "2026-12-07T17:02:00.000Z";
    const row = loadRowView(
      makeLoad({
        status: "tracking",
        code: null,
        pix: null,
        live: makeLive({ remainingKm: 152, lastSignalAt }),
      }),
    );

    expect(row.detail).toBe(`Em rastreio · posição de ${formatClock(lastSignalAt)}`);
    expect(row.figure).toBe("152 km");
    expect(row.figureNote).toBe("aprox.");
    expect(row.quiet).toBe(false);
  });

  it("AC-04.1 Em rastreio sem sinal usa quietSince e fica cinza", () => {
    const quietSince = "2026-12-07T16:10:00.000Z";
    const row = loadRowView(
      makeLoad({
        status: "tracking",
        code: null,
        pix: null,
        live: makeLive({
          remainingKm: 62,
          lastSignalAt: quietSince,
          quietSince,
        }),
      }),
    );

    expect(row.detail).toBe(`Aguardando sinal desde ${formatClock(quietSince)}`);
    expect(row.figure).toBe("62 km");
    expect(row.figureNote).toBe("sem sinal");
    expect(row.quiet).toBe(true);
  });

  it("AC-04.1 Em rastreio sem sinal e sem km mostra — no número", () => {
    const quietSince = "2026-12-07T16:10:00.000Z";
    const row = loadRowView(
      makeLoad({
        status: "tracking",
        code: null,
        pix: null,
        live: makeLive({
          remainingKm: null,
          lastSignalAt: quietSince,
          quietSince,
        }),
      }),
    );

    expect(row.figure).toBe("—");
    expect(row.figureNote).toBe("sem sinal");
    expect(row.quiet).toBe(true);
  });

  it("AC-04.1 Em rastreio parado usa stoppedSince", () => {
    const stoppedSince = "2026-12-07T16:40:00.000Z";
    const row = loadRowView(
      makeLoad({
        status: "tracking",
        code: null,
        pix: null,
        live: makeLive({ remainingKm: 42, stoppedSince }),
      }),
    );

    expect(row.detail).toBe(`Parado desde ${formatClock(stoppedSince)}`);
    expect(row.figure).toBe("42 km");
    expect(row.figureNote).toBe("parado");
    expect(row.quiet).toBe(true);
  });

  it("AC-04.1 quietSince vence stoppedSince", () => {
    const quietSince = "2026-12-07T16:10:00.000Z";
    const stoppedSince = "2026-12-07T16:40:00.000Z";
    const row = loadRowView(
      makeLoad({
        status: "tracking",
        code: null,
        pix: null,
        live: makeLive({ remainingKm: 42, quietSince, stoppedSince }),
      }),
    );

    expect(row.detail).toBe(`Aguardando sinal desde ${formatClock(quietSince)}`);
    expect(row.figureNote).toBe("sem sinal");
    expect(row.quiet).toBe(true);
  });

  it("AC-04.1 Em rastreio sem pontos aguarda o primeiro ponto", () => {
    const row = loadRowView(
      makeLoad({
        status: "tracking",
        code: null,
        pix: null,
        live: makeLive({
          remainingKm: null,
          coveragePercent: 0,
          lastSignalAt: null,
        }),
      }),
    );

    expect(row.detail).toBe("Em rastreio · aguardando o primeiro ponto");
    expect(row.figure).toBe("—");
    expect(row.figureNote).toBe("sem sinal");
    expect(row.quiet).toBe(true);
  });

  it("AC-14.7 encerrada pelo embarcador usa o rótulo Encerrada por você", () => {
    const load = makeLoad({
      status: "closed",
      outcome: "completed",
      closedBy: "shipper",
      code: null,
      pix: null,
      live: null,
      driverFirstName: null,
    });
    const row = loadRowView(load);

    expect(row.detail).toBe("Encerrada por você");
    expect(loadStatusLabel(load)).toBe("Encerrada por você");
    expect(row.figure).toBeNull();
    expect(row.figureNote).toBeNull();
    expect(row.quiet).toBe(false);
  });

  it("AC-04.1 Encerrada usa o rótulo do status, sem número e sem cinza", () => {
    const load = makeLoad({
      status: "closed",
      outcome: "completed",
      code: null,
      pix: null,
      live: null,
      driverFirstName: null,
    });
    const row = loadRowView(load);

    expect(row.detail).toBe(loadStatusLabel(load));
    expect(row.detail).toBe("Concluída");
    expect(row.figure).toBeNull();
    expect(row.figureNote).toBeNull();
    expect(row.quiet).toBe(false);
  });

  it("AC-04.1 Com nome, o detalhe começa pela rota", () => {
    const row = loadRowView(
      makeLoad({
        name: "NF 4821",
        status: "awaiting_payment",
        paidAt: null,
        pix: makePix("2026-12-07T12:30:00.000Z"),
      }),
    );

    expect(row.title).toBe("NF 4821");
    expect(row.detail).toBe("São Paulo → Santos · Aguardando Pix");
  });
});
