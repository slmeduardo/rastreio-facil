import type { Load, LoadQuote } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import {
  advance,
  createTestStore,
  flush,
  renderWithAuth,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";
import { LOAD_POLL_MS } from "./load-screen";
import { CREATION_UNCONFIRMED } from "./new-load-screen";

const PICKUP = { label: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 };
const DROPOFF = { label: "Porto de Santos", lat: -23.9, lng: -46.3 };
const QUOTE: LoadQuote = {
  priceCents: 1500,
  creditBalanceCents: 0,
  creditAppliedCents: 0,
  pixBaseCents: 1500,
  pixFeeCents: 15,
  pixTotalCents: 1515,
};
const LOAD: Load = {
  id: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
  status: "awaiting_payment",
  outcome: null,
  name: null,
  priceCents: 1500,
  creditAppliedCents: 0,
  pickup: { address: PICKUP.label, lat: PICKUP.lat, lng: PICKUP.lng },
  dropoff: { address: DROPOFF.label, lat: DROPOFF.lat, lng: DROPOFF.lng },
  createdAt: "2026-12-07T12:00:00.000Z",
  paidAt: null,
  code: null,
  pix: {
    status: "pending",
    baseCents: 1500,
    feeCents: 15,
    totalCents: 1515,
    copyPasteCode: "000201-fake-code",
    expiresAt: "2026-12-07T12:30:00.000Z",
    returned: false,
  },
  timeline: [],
  live: null,
  driverFirstName: null,
};

/** The pay button shows the Pix total (spec 04). */
const PAY = "Pagar R$\u00a015,15 com Pix";

async function press(name: string): Promise<void> {
  await fireEvent.press(screen.getByRole("button", { name }));
  await flush();
}

async function pick(label: "Coleta" | "Entrega", place: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText(label), place);
  await press(`Buscar ${label.toLowerCase()}`);
  await press(place);
}

describe("new load", () => {
  it("shows the price before paying and repeats the requestId on an unknown outcome", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    for (const place of [PICKUP, DROPOFF]) {
      http.script(`GET /places/search?q=${encodeURIComponent(place.label)}`, {
        status: 200,
        body: { places: [place] },
      });
    }
    http.script("GET /loads/quote", { status: 200, body: QUOTE });
    http.script("POST /loads", "network", { status: 201, body: LOAD });
    http.script(`GET /loads/${LOAD.id}`, { status: 200, body: LOAD });
    await renderWithAuth(store, { initialUrl: "/loads/new" });

    await pick("Coleta", PICKUP.label);
    await pick("Entrega", DROPOFF.label);
    expect(screen.getByRole("button", { name: PAY })).toBeOnTheScreen();
    expect(http.callsTo("POST /loads")).toHaveLength(0);

    await press(PAY);
    expect(screen.getByRole("alert")).toHaveTextContent(CREATION_UNCONFIRMED);
    await press(PAY);

    const bodies = http.callsTo("POST /loads").map((call) => JSON.parse(call.init.body ?? ""));
    expect(bodies).toHaveLength(2);
    expect(bodies[1].requestId).toBe(bodies[0].requestId);
    expect(bodies[0].expectedPixTotalCents).toBe(1515);
    expect(screen).toHavePathname(`/loads/${LOAD.id}`);
  });
});

describe("load screen", () => {
  it("shows the Pix and updates the situation by itself", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    // The Pix counts down against the clock: it must still be valid when the screen opens.
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const pending: Load = { ...LOAD, pix: LOAD.pix && { ...LOAD.pix, expiresAt } };
    const paid: Load = { ...LOAD, status: "paid", paidAt: "2026-12-07T12:05:00.000Z" };
    http.script(
      `GET /loads/${LOAD.id}`,
      { status: 200, body: pending },
      { status: 200, body: paid },
    );
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD.id}` });
    expect(screen.getByText("Aguardando o Pix")).toBeOnTheScreen();
    expect(screen.getByText("000201-fake-code")).toBeOnTheScreen();
    expect(screen.getByLabelText("QR Code do Pix")).toBeOnTheScreen();

    await advance(LOAD_POLL_MS);
    expect(screen.getByText("Paga")).toBeOnTheScreen();
    expect(screen.queryByText("000201-fake-code")).toBeNull();
    await advance(LOAD_POLL_MS);
    expect(http.callsTo(`GET /loads/${LOAD.id}`)).toHaveLength(2);
  });
});

describe("paid load", () => {
  it("shows the code and cancels only after the consequences are confirmed", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const paid: Load = { ...LOAD, status: "paid", pix: null, code: "ABCDEFGH2345" };
    const cancelled: Load = { ...paid, status: "closed", outcome: "cancelled", code: null };
    http.script(
      `GET /loads/${LOAD.id}`,
      { status: 200, body: paid },
      { status: 200, body: cancelled },
    );
    http.script(`POST /loads/${LOAD.id}/cancel`, { status: 200, body: cancelled });
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD.id}` });
    expect(screen.getByLabelText("Código A B C D   E F G H   2 3 4 5")).toBeOnTheScreen();

    await press("Cancelar carga");
    expect(http.callsTo(`POST /loads/${LOAD.id}/cancel`)).toHaveLength(0);
    // The last "Voltar" is the confirmation's; the first is the bar's (spec 02).
    const confirmationBack = screen.getAllByRole("button", { name: "Voltar" }).at(-1);
    if (confirmationBack === undefined) throw new Error("no Voltar button");
    await fireEvent.press(confirmationBack);
    await flush();
    expect(screen.queryByRole("button", { name: "Confirmar cancelamento" })).toBeNull();
    await press("Cancelar carga");
    await press("Confirmar cancelamento");

    expect(http.callsTo(`POST /loads/${LOAD.id}/cancel`)).toHaveLength(1);
    expect(screen.getByText("Cancelada")).toBeOnTheScreen();
  });
});

describe("delivery receipt", () => {
  it("downloads the photo only when asked", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const done: Load = {
      ...LOAD,
      status: "closed",
      outcome: "completed",
      pix: null,
      receiptTakenAt: "2026-12-07T18:00:00.000Z",
    };
    http.script(`GET /loads/${LOAD.id}`, { status: 200, body: done });
    http.script(`GET /loads/${LOAD.id}/receipt`, {
      status: 200,
      body: { takenAt: done.receiptTakenAt, photoBase64: "/9j/" },
    });
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD.id}` });
    expect(http.callsTo(`GET /loads/${LOAD.id}/receipt`)).toHaveLength(0);

    await press("Ver canhoto");
    expect(screen.getByLabelText("Foto do canhoto")).toBeOnTheScreen();
  });

  it("AC-10.6 expired receipt shows the 410 text with no retry button", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const done: Load = {
      ...LOAD,
      status: "closed",
      outcome: "completed",
      pix: null,
      receiptTakenAt: "2026-12-07T18:00:00.000Z",
    };
    http.script(`GET /loads/${LOAD.id}`, { status: 200, body: done });
    http.script(`GET /loads/${LOAD.id}/receipt`, {
      status: 410,
      body: { code: "receipt_expired" },
    });
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD.id}` });
    await press("Ver canhoto");

    expect(http.callsTo(`GET /loads/${LOAD.id}/receipt`)).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "A foto foi apagada 90 dias depois do fim da carga, como dizem os termos.",
    );
    expect(screen.queryByRole("button", { name: "Ver canhoto" })).toBeNull();
  });
});

describe("releasing the driver", () => {
  it("asks for confirmation and then shows the new code", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const linked: Load = { ...LOAD, status: "linked", pix: null, canReleaseDriver: true };
    const released: Load = { ...LOAD, status: "paid", pix: null, code: "ZZZZZZZZ2345" };
    http.script(
      `GET /loads/${LOAD.id}`,
      { status: 200, body: linked },
      { status: 200, body: released },
    );
    http.script(`POST /loads/${LOAD.id}/release-driver`, { status: 200, body: released });
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD.id}` });

    await press("Liberar motorista");
    expect(http.callsTo(`POST /loads/${LOAD.id}/release-driver`)).toHaveLength(0);
    await press("Confirmar liberação");

    expect(screen.getByLabelText("Código Z Z Z Z   Z Z Z Z   2 3 4 5")).toBeOnTheScreen();
  });
});

describe("AC-02.7 — creating a load does not leave the form behind", () => {
  it("AC-02.7 after creating the load, the header Voltar goes to / (Cargas ativas), not /loads/new", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    for (const place of [PICKUP, DROPOFF]) {
      http.script(`GET /places/search?q=${encodeURIComponent(place.label)}`, {
        status: 200,
        body: { places: [place] },
      });
    }
    http.script("GET /loads/quote", { status: 200, body: QUOTE });
    http.script("POST /loads", { status: 201, body: LOAD });
    http.script(`GET /loads/${LOAD.id}`, { status: 200, body: LOAD });
    http.script("GET /loads", { status: 200, body: { loads: [LOAD] } });
    await renderWithAuth(store, { initialUrl: "/loads/new" });

    await pick("Coleta", PICKUP.label);
    await pick("Entrega", DROPOFF.label);
    await press(PAY);

    expect(screen).toHavePathname(`/loads/${LOAD.id}`);
    // The header's Voltar comes before any confirmation's Voltar.
    const headerBack = screen.getAllByRole("button", { name: "Voltar" })[0];
    if (headerBack === undefined) {
      throw new Error("no header Voltar");
    }
    await fireEvent.press(headerBack);
    await flush();

    expect(screen).toHavePathname("/");
    expect(screen.getByRole("header", { name: "Cargas ativas" })).toBeOnTheScreen();
    expect(screen.queryByLabelText("Coleta")).toBeNull();
  });
});
