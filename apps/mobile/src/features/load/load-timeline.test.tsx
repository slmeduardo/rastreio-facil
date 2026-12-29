import type { Load } from "@rastreio/shared";
import { render, screen } from "@testing-library/react-native";
import { formatDateTime, LoadTimeline, TIMELINE_LABELS } from "./load-timeline";

function makeLoad(overrides: Partial<Load> = {}): Load {
  return {
    id: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
    status: "closed",
    outcome: "completed",
    name: null,
    priceCents: 1500,
    creditAppliedCents: 0,
    pickup: { address: "Avenida Paulista, 1000 - São Paulo, SP", lat: -23.5, lng: -46.6 },
    dropoff: { address: "Porto de Santos - Santos, SP", lat: -23.9, lng: -46.3 },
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

function stringsOf(node: unknown): string[] {
  if (typeof node === "string") {
    return [node];
  }
  if (Array.isArray(node)) {
    return node.flatMap(stringsOf);
  }
  if (node !== null && typeof node === "object" && "children" in node) {
    return stringsOf((node as { children?: unknown }).children);
  }
  return [];
}

const renderedText = (): string =>
  stringsOf(screen.toJSON())
    .filter((part) => part.trim() !== "")
    .join(" ")
    .replace(/\s+/g, " ");

describe("AC-04.9 — Linha do tempo", () => {
  it("AC-04.9 TIMELINE_LABELS tem os rótulos fixos dos eventos", () => {
    expect(TIMELINE_LABELS.created).toBe("Carga criada");
    expect(TIMELINE_LABELS.paid).toBe("Pagamento confirmado");
    expect(TIMELINE_LABELS.driver_linked).toBe("Motorista vinculado");
    expect(TIMELINE_LABELS.driver_released).toBe("Motorista saiu da carga");
    expect(TIMELINE_LABELS.tracking_started).toBe("Rastreio iniciado");
    expect(TIMELINE_LABELS.shipper_closed).toBe("Encerrada por você");
    expect(TIMELINE_LABELS.receipt_sent).toBe("Canhoto enviado");
    expect(TIMELINE_LABELS.outcome_corrected).toBe("Entrega confirmada pelo suporte");
  });

  it("AC-04.9 formatDateTime formata dia, mês, hora e minuto em pt-BR", () => {
    const iso = "2026-12-07T17:02:00.000Z";
    const expected = new Date(iso).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });

    expect(formatDateTime(iso)).toBe(expected);
  });

  it("AC-04.9 mostra cada evento com o rótulo e a hora, na ordem recebida", async () => {
    const events = [
      { kind: "created", at: "2026-12-07T12:00:00.000Z", label: "Carga criada" },
      { kind: "paid", at: "2026-12-07T12:05:00.000Z", label: "Pagamento confirmado" },
      { kind: "driver_linked", at: "2026-12-07T13:00:00.000Z", label: "Motorista vinculado" },
      { kind: "driver_released", at: "2026-12-07T13:30:00.000Z", label: "Motorista saiu da carga" },
      { kind: "driver_linked", at: "2026-12-07T14:00:00.000Z", label: "Motorista vinculado" },
      { kind: "tracking_started", at: "2026-12-07T14:10:00.000Z", label: "Rastreio iniciado" },
      { kind: "closed", at: "2026-12-07T18:00:00.000Z", label: "Concluída" },
    ] as const;
    const load = makeLoad({
      status: "closed",
      outcome: "completed",
      timeline: events.map(({ kind, at }) => ({ kind, at })),
    });

    await render(<LoadTimeline load={load} />);

    expect(screen.getByText("Linha do tempo")).toBeOnTheScreen();

    const text = renderedText();
    expect(text.split("Motorista vinculado").length - 1).toBe(2);
    let cursor = 0;
    for (const event of events) {
      const at = text.indexOf(event.label, cursor);
      expect(at).toBeGreaterThanOrEqual(cursor);
      cursor = at + event.label.length;
    }
    let timeCursor = 0;
    for (const event of events) {
      const at = text.indexOf(formatDateTime(event.at), timeCursor);
      expect(at).toBeGreaterThanOrEqual(timeCursor);
      timeCursor = at + 1;
    }
  });

  it("AC-04.9 mostra os rótulos de encerramento pelo embarcador e canhoto enviado", async () => {
    const load = makeLoad({
      timeline: [
        { kind: "shipper_closed", at: "2026-12-07T17:30:00.000Z" },
        { kind: "receipt_sent", at: "2026-12-07T18:02:00.000Z" },
      ],
    });

    await render(<LoadTimeline load={load} />);

    const text = renderedText();
    expect(text).toContain("Encerrada por você");
    expect(text).toContain("Canhoto enviado");
  });

  it("AC-04.9 o evento closed usa o rótulo do desfecho", async () => {
    const load = makeLoad({
      status: "closed",
      outcome: "cancelled",
      timeline: [{ kind: "closed", at: "2026-12-07T18:05:00.000Z" }],
    });

    await render(<LoadTimeline load={load} />);

    expect(renderedText()).toContain("Cancelada");
  });

  it("AC-28.6 mostra o evento de correção como Entrega confirmada pelo suporte", async () => {
    const load = makeLoad({
      timeline: [{ kind: "outcome_corrected", at: "2026-12-07T18:10:00.000Z" }],
    });

    await render(<LoadTimeline load={load} />);

    expect(renderedText()).toContain("Entrega confirmada pelo suporte");
  });

  it("AC-04.9 timeline vazia não mostra o cabeçalho nem eventos", async () => {
    await render(<LoadTimeline load={makeLoad({ timeline: [] })} />);

    expect(screen.queryByText("Linha do tempo")).toBeNull();
    expect(screen.queryByText("Carga criada")).toBeNull();
    expect(screen.queryByText("Concluída")).toBeNull();
  });
});
