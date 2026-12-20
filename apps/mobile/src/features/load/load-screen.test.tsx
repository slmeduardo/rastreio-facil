import type { Load } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { Linking } from "react-native";
import {
  advance,
  createTestStore,
  flush,
  renderWithAuth,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";
import { LOAD_TRACKING_POLL_MS } from "./load-screen";

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const ROUTE = `GET /loads/${LOAD_ID}`;

function makeLoad(overrides: Partial<Load> = {}): Load {
  return {
    id: LOAD_ID,
    status: "paid",
    outcome: null,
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

const visibleText = (): string =>
  stringsOf(screen.toJSON())
    .filter((part) => part.trim() !== "")
    .join(" ")
    .replace(/\s+/g, " ");

async function press(name: string): Promise<void> {
  await fireEvent.press(screen.getByRole("button", { name }));
  await flush();
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("AC-04.7 — Código para o motorista", () => {
  it("AC-04.7 carga paga mostra o código no totem, abre o WhatsApp com o texto fixado e some depois do vínculo", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const paid = makeLoad({
      status: "paid",
      code: "K7PM4QXR9TWD",
      timeline: [
        { kind: "created", at: "2026-12-07T12:00:00.000Z" },
        { kind: "paid", at: "2026-12-07T12:05:00.000Z" },
      ],
    });
    const linked = makeLoad({
      status: "linked",
      code: null,
      timeline: [...paid.timeline, { kind: "driver_linked", at: "2026-12-07T13:00:00.000Z" }],
    });
    http.script(ROUTE, { status: 200, body: paid }, { status: 200, body: linked });

    await renderWithAuth(store, { initialUrl: `/loads/${LOAD_ID}` });

    expect(screen.getByText("Código da carga")).toBeOnTheScreen();
    expect(visibleText()).toContain("K7PM 4QXR 9TWD");
    expect(screen.getByLabelText("Código K 7 P M   4 Q X R   9 T W D")).toBeOnTheScreen();

    await press("Enviar pelo WhatsApp");
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(openURL).toHaveBeenCalledWith(
      `https://wa.me/?text=${encodeURIComponent(
        "Código da carga no Rastreio Fácil: K7PM-4QXR-9TWD",
      )}`,
    );

    await advance(LOAD_TRACKING_POLL_MS);
    expect(screen.getByText("Aguardando o rastreio")).toBeOnTheScreen();
    expect(visibleText()).not.toContain("K7PM");
    expect(screen.queryByText("Código da carga")).toBeNull();
    expect(screen.queryByRole("button", { name: "Enviar pelo WhatsApp" })).toBeNull();
  });
});

describe("AC-04.11 — Estados finais", () => {
  it("AC-04.11 concluída com canhoto e cobertura mostra Entrega comprovada, a cobertura, a opção do canhoto e Nova carga", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const completed = makeLoad({
      status: "closed",
      outcome: "completed",
      code: null,
      receiptTakenAt: "2026-12-07T18:02:00.000Z",
      coveragePercent: 96,
      timeline: [
        { kind: "created", at: "2026-12-07T12:00:00.000Z" },
        { kind: "paid", at: "2026-12-07T12:05:00.000Z" },
        { kind: "tracking_started", at: "2026-12-07T14:00:00.000Z" },
        { kind: "receipt_sent", at: "2026-12-07T18:02:00.000Z" },
        { kind: "closed", at: "2026-12-07T18:05:00.000Z" },
      ],
    });
    http.script(ROUTE, { status: 200, body: completed });

    await renderWithAuth(store, { initialUrl: `/loads/${LOAD_ID}` });

    expect(screen.getByText("Entrega comprovada")).toBeOnTheScreen();
    expect(screen.getByText("96%")).toBeOnTheScreen();
    expect(screen.getByText("cobertura")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Ver canhoto" })).toBeOnTheScreen();
    expect(screen.getByRole("link", { name: "Nova carga" })).toBeOnTheScreen();
    expect(http.callsTo(`GET /loads/${LOAD_ID}/receipt`)).toHaveLength(0);
  });

  it("AC-04.11 cancelada mostra Cancelada e o link Nova carga", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const cancelled = makeLoad({
      status: "closed",
      outcome: "cancelled",
      code: null,
      timeline: [
        { kind: "created", at: "2026-12-07T12:00:00.000Z" },
        { kind: "paid", at: "2026-12-07T12:05:00.000Z" },
        { kind: "closed", at: "2026-12-07T18:05:00.000Z" },
      ],
    });
    http.script(ROUTE, { status: 200, body: cancelled });

    await renderWithAuth(store, { initialUrl: `/loads/${LOAD_ID}` });

    expect(screen.getAllByText("Cancelada").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Nova carga" })).toBeOnTheScreen();
  });

  it("AC-04.11 Pix vencido mostra Pix vencido e o link Nova carga", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const expired = makeLoad({
      status: "payment_expired",
      paidAt: null,
      code: null,
      pix: {
        status: "expired",
        baseCents: 1500,
        feeCents: 15,
        totalCents: 1515,
        copyPasteCode: null,
        expiresAt: "2026-12-07T12:30:00.000Z",
        returned: false,
      },
      timeline: [{ kind: "created", at: "2026-12-07T12:00:00.000Z" }],
    });
    http.script(ROUTE, { status: 200, body: expired });

    await renderWithAuth(store, { initialUrl: `/loads/${LOAD_ID}` });

    expect(screen.getAllByText("Pix vencido").length).toBeGreaterThan(0);
    expect(screen.getByText("Nada foi cobrado. Crie outra carga.")).toBeOnTheScreen();
    expect(screen.getByRole("link", { name: "Nova carga" })).toBeOnTheScreen();
  });

  it("AC-24.5 mostra Motorista: Ana no totem da carga vinculada", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const linked = makeLoad({ status: "linked", code: null, driverFirstName: "Ana" });
    http.script(ROUTE, { status: 200, body: linked });

    await renderWithAuth(store, { initialUrl: `/loads/${LOAD_ID}` });

    expect(screen.getByText("Motorista: Ana")).toBeOnTheScreen();
    expect(screen.getByText("Aguardando o rastreio")).toBeOnTheScreen();
  });
});
