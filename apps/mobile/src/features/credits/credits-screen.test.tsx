import { formatCents, type ShipperCredits } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { formatDateTime } from "@/features/load/load-timeline";
import {
  createTestStore,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";

const LOAD_A_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const LOAD_B_ID = "2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e";
const PICKUP = "Avenida Paulista, 1000 - São Paulo, SP";
const DROPOFF = "Porto de Santos - Santos, SP";
const DATES = [
  "2026-12-07T18:05:00.000Z",
  "2026-12-06T12:00:00.000Z",
  "2026-12-05T09:30:00.000Z",
] as const;
const EMPTY_CREDITS: ShipperCredits = { balanceCents: 0, entries: [] };
const EMPTY_TEXT =
  "Nenhum movimento ainda. Uma carga cancelada ou com código vencido vira crédito aqui.";

const CREDITS: ShipperCredits = {
  balanceCents: 1500,
  entries: [
    {
      id: "3c4d5e6f-7a8b-4c9d-8e0f-3a4b5c6d7e8f",
      kind: "cancelled",
      amountCents: 1500,
      createdAt: DATES[0],
      load: {
        id: LOAD_A_ID,
        name: "Carga Alfa",
        pickupAddress: PICKUP,
        dropoffAddress: DROPOFF,
      },
    },
    {
      id: "4d5e6f7a-8b9c-4d0e-9f1a-4b5c6d7e8f9a",
      kind: "applied_to_load",
      amountCents: -1500,
      createdAt: DATES[1],
      load: {
        id: LOAD_B_ID,
        name: null,
        pickupAddress: PICKUP,
        dropoffAddress: DROPOFF,
      },
    },
    {
      id: "5e6f7a8b-9c4d-4e0f-9f1a-4b5c6d7e8f9a",
      kind: "code_expired",
      amountCents: 1500,
      createdAt: DATES[2],
      load: null,
    },
  ],
};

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

describe("AC-04.14 — Créditos", () => {
  it("AC-04.14 mostra o saldo e os movimentos na ordem da API", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script("GET /credits", { status: 200, body: CREDITS });
    await renderWithAuth(store, { initialUrl: "/credits" });

    expect(screen.getByText("Saldo de crédito")).toBeOnTheScreen();
    expect(screen.getByText("para a próxima carga")).toBeOnTheScreen();
    expect(screen.getByText(formatCents(1500))).toBeOnTheScreen();
    expect(
      screen.getByText("O crédito abate o valor da próxima carga e não pode ser sacado."),
    ).toBeOnTheScreen();
    expect(screen.getByText("Movimentos")).toBeOnTheScreen();

    const firstDetail = `Carga Alfa · ${formatDateTime(DATES[0])}`;
    const secondDetail = `São Paulo → Santos · ${formatDateTime(DATES[1])}`;
    const thirdDetail = formatDateTime(DATES[2]);
    expect(screen.getByText("Carga cancelada")).toBeOnTheScreen();
    expect(screen.getByText(firstDetail)).toBeOnTheScreen();
    expect(screen.getByText("Usado em carga")).toBeOnTheScreen();
    expect(screen.getByText(secondDetail)).toBeOnTheScreen();
    expect(screen.getByText("Código vencido")).toBeOnTheScreen();
    expect(screen.getByText(thirdDetail)).toBeOnTheScreen();
    expect(screen.getAllByText(`+${formatCents(1500)}`)).toHaveLength(2);
    expect(screen.getByText(`−${formatCents(1500)}`)).toBeOnTheScreen();

    const text = visibleText();
    let cursor = 0;
    for (const part of [
      "Carga cancelada",
      firstDetail,
      "Usado em carga",
      secondDetail,
      "Código vencido",
      thirdDetail,
    ]) {
      const at = text.indexOf(part, cursor);
      expect(at).toBeGreaterThanOrEqual(cursor);
      cursor = at + part.length;
    }
  });

  it("AC-04.14 tocar num movimento com carga abre /loads/<id>", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script("GET /credits", { status: 200, body: CREDITS });
    await renderWithAuth(store, { initialUrl: "/credits" });

    const detail = `Carga Alfa · ${formatDateTime(DATES[0])}`;
    await fireEvent.press(screen.getByText(detail));
    await flush();

    expect(screen).toHavePathname(`/loads/${LOAD_A_ID}`);
  });

  it("AC-04.14 sem movimentos mostra o texto fixado", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script("GET /credits", { status: 200, body: EMPTY_CREDITS });
    await renderWithAuth(store, { initialUrl: "/credits" });

    expect(screen.getByText(EMPTY_TEXT)).toBeOnTheScreen();
    expect(screen.getByText("Movimentos")).toBeOnTheScreen();
    expect(screen.getByText(formatCents(0))).toBeOnTheScreen();
  });

  it("AC-04.14 com erro mostra o alerta e Tentar de novo", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script("GET /credits", { status: 503, body: { code: "service_unavailable" } });
    await renderWithAuth(store, { initialUrl: "/credits" });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "O serviço está ocupado. Tente de novo em alguns segundos.",
    );
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeOnTheScreen();
  });

  it("AC-04.14 na Conta do embarcador, Créditos leva a /credits", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const me = { status: 200, body: { user: SHIPPER_SESSION.user } };
    http.script("GET /auth/me", me, me);
    http.script("GET /credits", { status: 200, body: EMPTY_CREDITS });
    await renderWithAuth(store, { initialUrl: "/account" });

    await fireEvent.press(screen.getByText("Créditos"));
    await flush();

    expect(screen).toHavePathname("/credits");
  });

  it("AC-04.14 a Conta do motorista não tem Créditos", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    const me = { status: 200, body: { user: DRIVER_SESSION.user } };
    http.script("GET /auth/me", me, me);
    await renderWithAuth(store, { initialUrl: "/account" });

    expect(screen.queryByText("Créditos")).toBeNull();
    expect(http.callsTo("GET /credits")).toHaveLength(0);
  });
});
