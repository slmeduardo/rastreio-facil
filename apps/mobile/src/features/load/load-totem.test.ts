import type { Load, LoadLive } from "@rastreio/shared";
import { formatCents } from "@rastreio/shared";
import { formatClock } from "./load-row";
import { formatDateTime } from "./load-timeline";
import { loadTotem } from "./load-totem";

const PICKUP = { address: "Avenida Paulista, 1000 - São Paulo, SP", lat: -23.5, lng: -46.6 };
const DROPOFF = { address: "Rodovia Anhanguera, km 100 - Curitiba, PR", lat: -23.9, lng: -46.3 };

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
    coveragePercent: 94,
    lastSignalAt: "2026-12-07T17:02:00.000Z",
    quietSince: null,
    stoppedSince: null,
    ...overrides,
  };
}

type Totem = NonNullable<ReturnType<typeof loadTotem>>;

const norm = (text: string): string => text.replace(/\u00a0/g, " ");

function expectItem(
  item: Totem["items"][number] | undefined,
  want: { value: string; label: string; quiet?: boolean },
): void {
  expect(item).toBeDefined();
  expect(norm(item?.value ?? "")).toBe(norm(want.value));
  expect(item?.label).toBe(want.label);
  expect(item?.quiet === true).toBe(want.quiet === true);
}

function expectNoForecast(totem: Totem | null): void {
  expect(totem?.items.some((item) => /previs/i.test(item.label))).toBe(false);
}

describe("AC-04.8 — Totem por estado", () => {
  it("AC-04.8 aguardando pagamento não mostra o totem", () => {
    const load = makeLoad({
      status: "awaiting_payment",
      paidAt: null,
      pix: {
        status: "pending",
        baseCents: 1500,
        feeCents: 15,
        totalCents: 1515,
        copyPasteCode: "000201-fake-code",
        expiresAt: "2026-12-07T12:30:00.000Z",
        returned: false,
      },
    });

    expect(loadTotem(load)).toBeNull();
  });

  it("AC-04.8 Pix vencido mostra o aviso de que nada foi cobrado, sem itens", () => {
    const totem = loadTotem(makeLoad({ status: "payment_expired", paidAt: null }));

    expect(totem?.title).toBe("Pix vencido");
    expect(totem?.items).toEqual([]);
    expect(totem?.footnote).toBe("Nada foi cobrado. Crie outra carga.");
  });

  it("AC-04.8 carga paga com código mostra o código em três grupos e a validade", () => {
    const totem = loadTotem(makeLoad({ status: "paid", code: "K7PM4QXR9TWD" }));

    expect(totem?.title).toBe("Código da carga");
    expect(totem?.aside).toBe("uso único · 30 dias");
    expect(totem?.items).toEqual([]);
    expect(totem?.code).toBe("K7PM4QXR9TWD");
    expect(totem?.footnote).toBe("Envie ao motorista. O primeiro que usar fica com a carga.");
  });

  it("AC-04.8 carga paga sem código mostra o valor em crédito ao cancelar", () => {
    const totem = loadTotem(makeLoad({ status: "paid", code: null }));

    expect(totem?.title).toBe("Sem código disponível");
    expect(totem?.items).toEqual([]);
    expect(norm(totem?.footnote ?? "")).toBe(
      norm(`Cancele para receber ${formatCents(1500)} em crédito.`),
    );
  });

  it("AC-24.4 carga paga com Pix devolvido mostra Pix devolvido e o texto de suporte, sem promessa de crédito", () => {
    const totem = loadTotem(
      makeLoad({
        status: "paid",
        code: null,
        pix: {
          status: "paid",
          baseCents: 1500,
          feeCents: 15,
          totalCents: 1515,
          copyPasteCode: "000201-fake-code",
          expiresAt: "2026-12-07T12:30:00.000Z",
          returned: true,
        },
      }),
    );

    expect(totem?.title).toBe("Pix devolvido");
    expect(totem?.items).toEqual([]);
    expect(totem?.footnote).toBe(
      "O pagamento desta carga foi devolvido pelo banco. Fale com o suporte.",
    );
    expect(totem?.footnote).not.toMatch(/crédito/i);
  });

  it("AC-24.5 motorista vinculado e em rastreio mostram o primeiro nome no totem", () => {
    const linked = loadTotem(makeLoad({ status: "linked", driverFirstName: "Ana" }));
    expect(linked?.driver).toBe("Motorista: Ana");
    const tracking = loadTotem(
      makeLoad({ status: "tracking", driverFirstName: "Ana", live: makeLive() }),
    );
    expect(tracking?.driver).toBe("Motorista: Ana");
    const paid = loadTotem(
      makeLoad({ status: "paid", code: "K7PM4QXR9TWD", driverFirstName: "Ana" }),
    );
    expect(paid?.driver).toBeUndefined();
  });

  it("AC-04.8 motorista vinculado mostra a hora do último vínculo e o início pelo motorista", () => {
    const firstLink = "2026-12-07T13:00:00.000Z";
    const lastLink = "2026-12-07T14:00:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "linked",
        timeline: [
          { kind: "created", at: "2026-12-07T12:00:00.000Z" },
          { kind: "paid", at: "2026-12-07T12:05:00.000Z" },
          { kind: "driver_linked", at: firstLink },
          { kind: "driver_released", at: "2026-12-07T13:30:00.000Z" },
          { kind: "driver_linked", at: lastLink },
        ],
      }),
    );

    expect(totem?.title).toBe("Aguardando o rastreio");
    expect(totem?.aside).toBe(`vinculado às ${formatClock(lastLink)}`);
    expect(totem?.items).toEqual([]);
    expect(totem?.footnote).toBe("O motorista inicia o rastreio no app ao sair para a coleta.");
  });

  it("AC-24.3 em rastreio com o prazo vencido mostra o fim do prazo com a data de resultBy", () => {
    const trackingEndsAt = "2026-12-16T12:00:00.000Z";
    const resultBy = "2026-12-20T12:00:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "tracking",
        trackingEndsAt,
        resultBy,
        live: makeLive(),
      }),
      Date.parse("2026-12-16T12:00:01.000Z"),
    );

    expect(totem?.title).toBe("Prazo do rastreio encerrado");
    expect(norm(totem?.footnote ?? "")).toBe(
      norm(
        `Sem foto do canhoto, a carga termina como entrega não comprovada até ${formatDateTime(resultBy)}.`,
      ),
    );
  });

  it("AC-24.3 antes do prazo o totem continua mostrando o rastreio normal", () => {
    const trackingEndsAt = "2026-12-16T12:00:00.000Z";
    const resultBy = "2026-12-20T12:00:00.000Z";
    const totem = loadTotem(
      makeLoad({ status: "tracking", trackingEndsAt, resultBy, live: makeLive() }),
      Date.parse("2026-12-16T11:59:59.000Z"),
    );

    expect(totem?.title).toBe("A caminho de Curitiba");
  });

  it("AC-04.8 em rastreio sem pontos aguarda o primeiro ponto, com km quieto e cobertura", () => {
    const totem = loadTotem(
      makeLoad({
        status: "tracking",
        live: makeLive({
          remainingKm: null,
          coveragePercent: 12,
          lastSignalAt: null,
        }),
      }),
    );

    expect(totem?.title).toBe("Aguardando o primeiro ponto");
    expect(totem?.items).toHaveLength(2);
    expectItem(totem?.items[0], { value: "—", label: "faltam (aprox.)", quiet: true });
    expectItem(totem?.items[1], { value: "12%", label: "cobertura" });
    expectNoForecast(totem);
  });

  it("AC-04.8 em rastreio normal mostra a caminho da cidade da entrega, 152 km, cobertura e a posição", () => {
    const lastSignalAt = "2026-12-07T17:02:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "tracking",
        live: makeLive({
          remainingKm: 152,
          coveragePercent: 94,
          lastSignalAt,
        }),
      }),
    );

    expect(totem?.title).toBe("A caminho de Curitiba");
    expect(totem?.aside).toBe(`posição de ${formatClock(lastSignalAt)}`);
    expect(totem?.items).toHaveLength(2);
    expectItem(totem?.items[0], { value: "152 km", label: "faltam (aprox.)" });
    expectItem(totem?.items[1], { value: "94%", label: "cobertura" });
    expect(totem?.footnote).toBe("Endereços travados desde o início do rastreio.");
    expectNoForecast(totem);
  });

  it("AC-04.8 em rastreio sem sinal mostra Aguardando sinal, o último sinal, 3,2 km e cobertura quietos", () => {
    const lastSignalAt = "2026-12-07T16:10:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "tracking",
        live: makeLive({
          remainingKm: 3.2,
          coveragePercent: 42,
          lastSignalAt,
          quietSince: lastSignalAt,
        }),
      }),
    );

    expect(totem?.title).toBe("Aguardando sinal");
    expect(totem?.aside).toBe(`último sinal ${formatClock(lastSignalAt)}`);
    expect(totem?.items).toHaveLength(2);
    expectItem(totem?.items[0], { value: "3,2 km", label: "faltam (aprox.)", quiet: true });
    expectItem(totem?.items[1], { value: "42%", label: "cobertura", quiet: true });
    expect(totem?.footnote).toBe("Os pontos chegam quando a internet voltar.");
    expectNoForecast(totem);
  });

  it("AC-04.8 em rastreio sem sinal e sem km mostra — quieto", () => {
    const lastSignalAt = "2026-12-07T16:10:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "tracking",
        live: makeLive({
          remainingKm: null,
          lastSignalAt,
          quietSince: lastSignalAt,
        }),
      }),
    );

    expect(totem?.title).toBe("Aguardando sinal");
    expectItem(totem?.items[0], { value: "—", label: "faltam (aprox.)", quiet: true });
    expectItem(totem?.items[1], { value: "94%", label: "cobertura", quiet: true });
  });

  it("AC-04.8 quietSince tem precedência sobre stoppedSince", () => {
    const quietSince = "2026-12-07T16:10:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "tracking",
        live: makeLive({
          lastSignalAt: quietSince,
          quietSince,
          stoppedSince: "2026-12-07T16:40:00.000Z",
        }),
      }),
    );

    expect(totem?.title).toBe("Aguardando sinal");
    expect(totem?.footnote).toBe("Os pontos chegam quando a internet voltar.");
  });

  it("AC-04.8 em rastreio parado mostra Parado desde, a posição e os dois números quietos", () => {
    const lastSignalAt = "2026-12-07T17:05:00.000Z";
    const stoppedSince = "2026-12-07T16:40:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "tracking",
        live: makeLive({
          remainingKm: 42,
          coveragePercent: 80,
          lastSignalAt,
          stoppedSince,
        }),
      }),
    );

    expect(totem?.title).toBe(`Parado desde ${formatClock(stoppedSince)}`);
    expect(totem?.aside).toBe(`posição de ${formatClock(lastSignalAt)}`);
    expect(totem?.items).toHaveLength(2);
    expectItem(totem?.items[0], { value: "42 km", label: "faltam (aprox.)", quiet: true });
    expectItem(totem?.items[1], { value: "80%", label: "cobertura", quiet: true });
    expect(totem?.footnote).toBe("Parar na estrada é normal.");
    expectNoForecast(totem);
  });
});

describe("AC-04.8 — Totem dos estados finais", () => {
  it("AC-04.8 concluída mostra a entrega comprovada no horário do canhoto, a cobertura e o prêmio", () => {
    const receiptSentAt = "2026-12-07T18:02:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "closed",
        outcome: "completed",
        paidAt: "2026-12-07T12:05:00.000Z",
        receiptTakenAt: receiptSentAt,
        coveragePercent: 96,
        timeline: [
          { kind: "receipt_sent", at: receiptSentAt },
          { kind: "closed", at: "2026-12-07T18:05:00.000Z" },
        ],
      }),
    );

    expect(totem?.title).toBe("Entrega comprovada");
    expect(totem?.items).toHaveLength(2);
    expectItem(totem?.items[0], { value: formatClock(receiptSentAt), label: "entregue" });
    expectItem(totem?.items[1], { value: "96%", label: "cobertura" });
    expect(norm(totem?.footnote ?? "")).toBe(norm(`${formatCents(700)} vão para o motorista.`));
    expectNoForecast(totem);
  });

  it("AC-04.8 concluída sem canhoto no histórico usa o horário do fechamento e omite cobertura ausente", () => {
    const closedAt = "2026-12-07T18:30:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "closed",
        outcome: "completed",
        timeline: [{ kind: "closed", at: closedAt }],
      }),
    );

    expect(totem?.title).toBe("Entrega comprovada");
    expect(totem?.items).toHaveLength(1);
    expectItem(totem?.items[0], { value: formatClock(closedAt), label: "entregue" });
  });

  it("AC-04.8 cancelada mostra o valor em crédito", () => {
    const totem = loadTotem(
      makeLoad({
        status: "closed",
        outcome: "cancelled",
        timeline: [{ kind: "closed", at: "2026-12-07T18:05:00.000Z" }],
      }),
    );

    expect(totem?.title).toBe("Cancelada");
    expect(totem?.items).toHaveLength(1);
    expectItem(totem?.items[0], { value: formatCents(1500), label: "em crédito" });
  });

  it("AC-27.8 cancelada com Pix devolvido antes do vínculo mostra o aviso sem crédito", () => {
    const totem = loadTotem(
      makeLoad({
        status: "closed",
        outcome: "cancelled",
        pix: {
          status: "paid",
          baseCents: 1500,
          feeCents: 15,
          totalCents: 1515,
          copyPasteCode: "000201-fake-code",
          expiresAt: "2026-12-07T12:30:00.000Z",
          returned: true,
        },
      }),
    );

    expect(totem?.title).toBe("Cancelada: o Pix foi devolvido pelo banco.");
    expect(totem?.items).toEqual([]);
    expect(totem?.footnote).toBeUndefined();
  });

  it("AC-04.8 código vencido mostra o valor em crédito", () => {
    const totem = loadTotem(
      makeLoad({
        status: "closed",
        outcome: "code_expired",
        timeline: [{ kind: "closed", at: "2026-12-07T18:05:00.000Z" }],
      }),
    );

    expect(totem?.title).toBe("Código vencido");
    expect(totem?.items).toHaveLength(1);
    expectItem(totem?.items[0], { value: formatCents(1500), label: "em crédito" });
  });

  it("AC-04.8 entrega não comprovada usa o título do desfecho", () => {
    const totem = loadTotem(
      makeLoad({
        status: "closed",
        outcome: "unproven_delivery",
        coveragePercent: 55,
        timeline: [{ kind: "closed", at: "2026-12-07T18:05:00.000Z" }],
      }),
    );

    expect(totem?.title).toBe("Entrega não comprovada");
    expectNoForecast(totem);
  });

  it("AC-04.8 low_coverage legado usa o título da regra anterior", () => {
    const totem = loadTotem(
      makeLoad({
        status: "closed",
        outcome: "low_coverage",
        coveragePercent: 35,
        timeline: [{ kind: "closed", at: "2026-12-07T18:05:00.000Z" }],
      }),
    );

    expect(totem?.title).toBe("Encerrada sem prêmio (regra anterior)");
    expectNoForecast(totem);
  });

  it("AC-14.7 encerrada pelo embarcador mostra Encerrada por você, a cobertura e o prêmio do motorista", () => {
    const closedAt = "2026-12-07T18:30:00.000Z";
    const totem = loadTotem(
      makeLoad({
        status: "closed",
        outcome: "completed",
        closedBy: "shipper",
        coveragePercent: 35,
        timeline: [
          { kind: "shipper_closed", at: closedAt },
          { kind: "closed", at: closedAt },
        ],
      }),
    );

    expect(totem?.title).toBe("Encerrada por você");
    expect(totem?.items).toHaveLength(2);
    expectItem(totem?.items[0], { value: formatClock(closedAt), label: "encerrada" });
    expectItem(totem?.items[1], { value: "35%", label: "cobertura" });
    expect(norm(totem?.footnote ?? "")).toBe(norm(`O motorista recebe ${formatCents(700)}.`));
    expectNoForecast(totem);
  });
});
