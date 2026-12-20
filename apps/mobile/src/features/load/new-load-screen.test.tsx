import { distanceMeters, type Load, type LoadQuote, type Place } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { createTestStore, flush, renderWithAuth, SHIPPER_SESSION } from "@/test/render-with-auth";
import { formatKm } from "./load-row";

const PICKUP: Place = { label: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 };
const DROPOFF: Place = { label: "Porto de Santos", lat: -23.9, lng: -46.3 };
const NEAR_PICKUP: Place = { label: "Centro", lat: -23.5, lng: -46.6 };
const NEAR_DROPOFF: Place = { label: "Bairro", lat: -23.52, lng: -46.58 };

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

async function press(name: string | RegExp): Promise<void> {
  await fireEvent.press(screen.getByRole("button", { name }));
  await flush();
}

async function pick(label: "Coleta" | "Entrega", place: Place): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText(label), place.label);
  await press(`Buscar ${label.toLowerCase()}`);
  await press(place.label);
}

async function openNewLoad(
  options: { quote?: LoadQuote; name?: string; places?: readonly [Place, Place] } = {},
) {
  const { store, http } = createTestStore({ session: SHIPPER_SESSION });
  const [pickup, dropoff] = options.places ?? [PICKUP, DROPOFF];
  for (const place of [pickup, dropoff]) {
    http.script(`GET /places/search?q=${encodeURIComponent(place.label)}`, {
      status: 200,
      body: { places: [place] },
    });
  }
  http.script("GET /loads/quote", { status: 200, body: options.quote ?? QUOTE });
  http.script("POST /loads", { status: 201, body: LOAD });
  http.script(`GET /loads/${LOAD.id}`, { status: 200, body: LOAD });
  await renderWithAuth(store, { initialUrl: "/loads/new" });
  if (options.name !== undefined) {
    await fireEvent.changeText(screen.getByLabelText("Nome da carga (opcional)"), options.name);
    await flush();
  }
  return { store, http };
}

function paymentBody(http: Awaited<ReturnType<typeof openNewLoad>>["http"]): {
  name?: string;
} {
  const calls = http.callsTo("POST /loads");
  expect(calls).toHaveLength(1);
  const call = calls[0];
  if (call === undefined) {
    throw new Error("no POST /loads");
  }
  return JSON.parse(call.init.body ?? "") as { name?: string };
}

function expectShown(pattern: RegExp): void {
  expect(screen.queryAllByText(pattern).length).toBeGreaterThan(0);
}

describe("AC-04.3 — nome opcional da carga", () => {
  it("AC-04.3 o campo aceita até 60 caracteres e o nome digitado vai no POST /loads", async () => {
    const { http } = await openNewLoad({ name: "NF 4821" });
    expect(screen.getByLabelText("Nome da carga (opcional)")).toHaveProp("maxLength", 60);

    await pick("Coleta", PICKUP);
    await pick("Entrega", DROPOFF);
    await press(/Pagar R\$\s15,15 com Pix/);

    expect(paymentBody(http).name).toBe("NF 4821");
  });

  it("AC-04.3 sem nome o corpo não leva nome preenchido", async () => {
    const { http } = await openNewLoad();

    await pick("Coleta", PICKUP);
    await pick("Entrega", DROPOFF);
    await press(/Pagar R\$\s15,15 com Pix/);

    const body = paymentBody(http);
    expect(body.name === undefined || body.name === "").toBe(true);
  });
});

describe("AC-04.5 — resumo sem previsão", () => {
  it("AC-04.5 mostra preço, crédito usado, taxa, distância em linha reta e o total no botão", async () => {
    const withCredit: LoadQuote = {
      priceCents: 1500,
      creditBalanceCents: 500,
      creditAppliedCents: 500,
      pixBaseCents: 1000,
      pixFeeCents: 15,
      pixTotalCents: 1015,
    };
    const expectedDistance = `≈ ${formatKm(distanceMeters(PICKUP, DROPOFF) / 1000)}`;
    await openNewLoad({ quote: withCredit });
    await pick("Coleta", PICKUP);
    await pick("Entrega", DROPOFF);

    expect(screen.getByText("Rastreio da carga")).toBeOnTheScreen();
    expectShown(/R\$\s15,00/);
    expect(screen.getByText("por carga")).toBeOnTheScreen();
    expect(screen.getByText(expectedDistance)).toBeOnTheScreen();
    expect(screen.getByText("em linha reta")).toBeOnTheScreen();
    expect(screen.getByText(/Crédito usado/)).toBeOnTheScreen();
    expectShown(/R\$\s5,00/);
    expect(screen.getByText(/Taxa do Pix/)).toBeOnTheScreen();
    expectShown(/R\$\s0,15/);
    expect(screen.getByText(/Código sem uso em 30 dias/)).toBeOnTheScreen();
    expect(screen.getByText(/vira crédito/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /Pagar R\$\s10,15 com Pix/ })).toBeOnTheScreen();
    expect(screen.queryByText(/previsão/i)).toBeNull();
    expect(screen.queryByText(/de viagem/i)).toBeNull();
  });

  it("AC-04.5 sem crédito não mostra 'Crédito usado' e calcula a distância das coordenadas", async () => {
    const expectedDistance = `≈ ${formatKm(distanceMeters(NEAR_PICKUP, NEAR_DROPOFF) / 1000)}`;
    await openNewLoad({ quote: QUOTE, places: [NEAR_PICKUP, NEAR_DROPOFF] });
    await pick("Coleta", NEAR_PICKUP);
    await pick("Entrega", NEAR_DROPOFF);

    expect(screen.getByText(expectedDistance)).toBeOnTheScreen();
    expect(screen.getByText(/Taxa do Pix/)).toBeOnTheScreen();
    expect(screen.queryByText(/Crédito usado/)).toBeNull();
    expect(screen.getByRole("button", { name: /Pagar R\$\s15,15 com Pix/ })).toBeOnTheScreen();
    expect(screen.queryByText(/previsão/i)).toBeNull();
    expect(screen.queryByText(/de viagem/i)).toBeNull();
  });

  it("AC-04.5 com o crédito cobrindo o total o botão é 'Pagar com crédito'", async () => {
    const fullCredit: LoadQuote = {
      priceCents: 1500,
      creditBalanceCents: 1500,
      creditAppliedCents: 1500,
      pixBaseCents: 0,
      pixFeeCents: 0,
      pixTotalCents: 0,
    };
    await openNewLoad({ quote: fullCredit });
    await pick("Coleta", PICKUP);
    await pick("Entrega", DROPOFF);

    expect(screen.getByText(/Crédito usado/)).toBeOnTheScreen();
    expectShown(/R\$\s15,00/);
    expect(screen.getByRole("button", { name: "Pagar com crédito" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /Pagar .* com Pix/ })).toBeNull();
    expect(screen.queryByText(/previsão/i)).toBeNull();
    expect(screen.queryByText(/de viagem/i)).toBeNull();
  });
});
