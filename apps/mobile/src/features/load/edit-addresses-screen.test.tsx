import type { Load, Place } from "@rastreio/shared";
import { fireEvent, screen, within } from "expo-router/testing-library";
import { createTestStore, flush, renderWithAuth, SHIPPER_SESSION } from "@/test/render-with-auth";

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const PICKUP_ADDRESS = "Avenida Paulista, 1000 - São Paulo, SP";
const DROPOFF_ADDRESS = "Porto de Santos - Santos, SP";
const NEW_PICKUP: Place = { label: "Praça da Sé, 100", lat: -23.55, lng: -46.63 };
const NEW_DROPOFF: Place = { label: "Rua XV de Novembro, 950", lat: -25.43, lng: -49.27 };

function makeLoad(overrides: Partial<Load> = {}): Load {
  return {
    id: LOAD_ID,
    status: "paid",
    outcome: null,
    name: null,
    priceCents: 1500,
    creditAppliedCents: 0,
    pickup: { address: PICKUP_ADDRESS, lat: -23.5, lng: -46.6 },
    dropoff: { address: DROPOFF_ADDRESS, lat: -23.9, lng: -46.3 },
    createdAt: "2026-12-07T12:00:00.000Z",
    paidAt: "2026-12-07T12:05:00.000Z",
    code: "K7PM4QXR9TWD",
    pix: null,
    timeline: [],
    live: null,
    driverFirstName: null,
    addressEditsLeft: 2,
    ...overrides,
  };
}

const LOAD = makeLoad();
const UPDATED = makeLoad({
  dropoff: { address: NEW_DROPOFF.label, lat: NEW_DROPOFF.lat, lng: NEW_DROPOFF.lng },
  addressEditsLeft: 1,
  timeline: [
    { kind: "created", at: "2026-12-07T12:00:00.000Z" },
    { kind: "paid", at: "2026-12-07T12:05:00.000Z" },
    { kind: "address_edited", at: "2026-12-07T12:10:00.000Z" },
  ],
});

const GET_LOAD = `GET /loads/${LOAD_ID}`;
const PATCH_LOAD = `PATCH /loads/${LOAD_ID}/addresses`;

async function press(name: string | RegExp): Promise<void> {
  await fireEvent.press(screen.getByRole("button", { name }));
  await flush();
}

function dialogFor(title: string) {
  const heading = screen.getByRole("header", { name: title });
  let node = heading.parent;
  while (node !== null && node.props.accessibilityViewIsModal !== true) {
    node = node.parent;
  }
  if (node === null) {
    throw new Error(`no modal dialog for ${title}`);
  }
  return node;
}

async function search(label: "Coleta" | "Entrega", place: Place): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText(label), place.label);
  await press(`Buscar ${label.toLowerCase()}`);
  await press(place.label);
}

function scriptSearch(place: Place, http: ReturnType<typeof createTestStore>["http"]): void {
  http.script(`GET /places/search?q=${encodeURIComponent(place.label)}`, {
    status: 200,
    body: { places: [place] },
  });
}

describe("AC-06.5 — Tela de corrigir endereços", () => {
  it("AC-06.5 escolhe outro lugar, confirma no diálogo, envia só o ponto mudado e volta ao detalhe", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script(
      GET_LOAD,
      { status: 200, body: LOAD },
      { status: 200, body: LOAD },
      { status: 200, body: UPDATED },
    );
    scriptSearch(NEW_DROPOFF, http);
    http.script(PATCH_LOAD, { status: 200, body: UPDATED });
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD_ID}` });

    expect(screen.getByRole("button", { name: "Corrigir endereços" })).toBeOnTheScreen();
    expect(screen.getByText("2 correções restantes, antes do rastreio")).toBeOnTheScreen();

    await press("Corrigir endereços");
    expect(screen).toHavePathname(`/loads/${LOAD_ID}/edit-addresses`);
    expect(screen.getByText(`Coleta: ${PICKUP_ADDRESS}`)).toBeOnTheScreen();
    expect(screen.getByText(`Entrega: ${DROPOFF_ADDRESS}`)).toBeOnTheScreen();

    const save = () => screen.getByRole("button", { name: "Salvar correção" });
    expect(save()).toBeDisabled();

    await press("Trocar entrega");
    expect(save()).toBeDisabled();
    await search("Entrega", NEW_DROPOFF);
    expect(screen.getByText(`Entrega: ${NEW_DROPOFF.label}`)).toBeOnTheScreen();
    expect(save()).not.toBeDisabled();

    await press("Salvar correção");
    expect(screen.getByRole("header", { name: "Corrigir os endereços?" })).toBeOnTheScreen();
    expect(screen.getByText("O motorista vê o que mudou. Resta 1 correção.")).toBeOnTheScreen();
    expect(http.callsTo(PATCH_LOAD)).toHaveLength(0);

    await press("Confirmar correção");

    const calls = http.callsTo(PATCH_LOAD);
    expect(calls).toHaveLength(1);
    const sent = calls[0];
    expect(sent?.init.method).toBe("PATCH");
    expect(JSON.parse(sent?.init.body ?? "")).toEqual({
      dropoff: { address: NEW_DROPOFF.label, lat: NEW_DROPOFF.lat, lng: NEW_DROPOFF.lng },
    });
    expect(sent?.init.headers.Authorization).toBe(`Bearer ${SHIPPER_SESSION.token}`);

    expect(screen).toHavePathname(`/loads/${LOAD_ID}`);
    expect(screen.getByText(NEW_DROPOFF.label)).toBeOnTheScreen();
    expect(screen.getByText("1 correção restante, antes do rastreio")).toBeOnTheScreen();
    expect(screen.getByText("Endereço corrigido")).toBeOnTheScreen();
  });

  it("AC-06.5 com 1 correção restante o diálogo avisa que é a última correção", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script(GET_LOAD, { status: 200, body: makeLoad({ addressEditsLeft: 1 }) });
    scriptSearch(NEW_PICKUP, http);
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD_ID}/edit-addresses` });

    await press("Trocar coleta");
    await search("Coleta", NEW_PICKUP);
    await press("Salvar correção");

    expect(screen.getByRole("header", { name: "Corrigir os endereços?" })).toBeOnTheScreen();
    expect(
      screen.getByText("O motorista vê o que mudou. Esta é a última correção."),
    ).toBeOnTheScreen();

    await fireEvent.press(
      within(dialogFor("Corrigir os endereços?")).getByRole("button", { name: "Voltar" }),
    );
    await flush();
    expect(screen.queryByRole("header", { name: "Corrigir os endereços?" })).toBeNull();
    expect(http.callsTo(PATCH_LOAD)).toHaveLength(0);
  });

  it.each<[string, string]>([
    ["address_edits_exhausted", "As correções acabaram."],
    ["addresses_locked", "O rastreio já começou: os endereços estão travados."],
  ])("AC-06.5 %s mostra o texto mapeado e fica na tela", async (code, message) => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script(GET_LOAD, { status: 200, body: LOAD });
    scriptSearch(NEW_DROPOFF, http);
    http.script(PATCH_LOAD, { status: 409, body: { code } });
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD_ID}/edit-addresses` });

    await press("Trocar entrega");
    await search("Entrega", NEW_DROPOFF);
    await press("Salvar correção");
    await press("Confirmar correção");

    expect(screen).toHavePathname(`/loads/${LOAD_ID}/edit-addresses`);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(http.callsTo(PATCH_LOAD)).toHaveLength(1);
  });

  it("AC-06.5 sem correções restantes o botão Corrigir endereços não aparece no detalhe", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script(GET_LOAD, { status: 200, body: makeLoad({ addressEditsLeft: 0 }) });
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD_ID}` });

    expect(screen.queryByRole("button", { name: "Corrigir endereços" })).toBeNull();
    expect(screen.queryByText(/correç(ão|ões) restante/)).toBeNull();
  });
});
