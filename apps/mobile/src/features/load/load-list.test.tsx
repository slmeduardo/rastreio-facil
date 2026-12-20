import type { Load, LoadLive } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { createTestStore, flush, renderWithAuth, SHIPPER_SESSION } from "@/test/render-with-auth";
import { filterLoads, LOAD_CHIPS } from "./load-filters";
import { LoadList } from "./load-list";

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

function makeLoad(
  id: string,
  name: string,
  pickup: string,
  dropoff: string,
  overrides: Partial<Load> = {},
): Load {
  return {
    id: `00000000-0000-4000-8000-${id.padStart(12, "0")}`,
    status: "paid",
    outcome: null,
    name,
    priceCents: 1500,
    creditAppliedCents: 0,
    pickup: { address: pickup, lat: -23.5, lng: -46.6 },
    dropoff: { address: dropoff, lat: -23.9, lng: -46.3 },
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

const AWAITING = makeLoad(
  "1",
  "Carga Alfa",
  "Avenida Paulista, 1000 - São Paulo, SP",
  "Porto de Santos - Santos, SP",
  {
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
  },
);
const PAID = makeLoad(
  "2",
  "Carga Beta",
  "Rua XV de Novembro, 500 - Curitiba, PR",
  "Rodovia Anhanguera, km 100 - Campinas, SP",
  { status: "paid", code: "K7PM4QXR9TWD" },
);
const LINKED = makeLoad(
  "3",
  "Carga Gama",
  "Avenida Brasil, 2000 - Rio de Janeiro, RJ",
  "Avenida Assis Brasil, 3000 - Porto Alegre, RS",
  { status: "linked" },
);
const TRACKING = makeLoad(
  "4",
  "Carga Delta",
  "Avenida Afonso Pena, 1500 - Belo Horizonte, MG",
  "Porto de Santos - Santos, SP",
  { status: "tracking", live: makeLive() },
);
const TRACKING_EPSILON = makeLoad(
  "5",
  "Carga Épsilon",
  "Rua das Flores, 1 - Campinas, SP",
  "Rua B, 2 - Sorocaba, SP",
  { status: "tracking", live: makeLive() },
);
const COMPLETED = makeLoad("6", "Carga Zeta", "Rua A - Curitiba, PR", "Rua C - Santos, SP", {
  status: "closed",
  outcome: "completed",
  paidAt: null,
});
const CANCELLED = makeLoad("7", "Carga Eta", "Rua D - Curitiba, PR", "Rua E - Santos, SP", {
  status: "closed",
  outcome: "cancelled",
  paidAt: null,
});
const LOW_COVERAGE = makeLoad("8", "Carga Teta", "Rua F - Curitiba, PR", "Rua G - Santos, SP", {
  status: "closed",
  outcome: "low_coverage",
  paidAt: null,
});
const CODE_EXPIRED = makeLoad("9", "Carga Iota", "Rua H - Curitiba, PR", "Rua I - Santos, SP", {
  status: "closed",
  outcome: "code_expired",
  paidAt: null,
});
const EXPIRED_PIX = makeLoad("10", "Carga Kapa", "Rua J - Curitiba, PR", "Rua K - Santos, SP", {
  status: "payment_expired",
  paidAt: null,
  pix: {
    status: "expired",
    baseCents: 1500,
    feeCents: 15,
    totalCents: 1515,
    copyPasteCode: null,
    expiresAt: "2026-12-07T12:30:00.000Z",
    returned: false,
  },
});

const ALL_LOADS: Load[] = [
  AWAITING,
  PAID,
  LINKED,
  TRACKING,
  TRACKING_EPSILON,
  COMPLETED,
  CANCELLED,
  LOW_COVERAGE,
  CODE_EXPIRED,
  EXPIRED_PIX,
];

const ACTIVE_LOADS: Load[] = [
  AWAITING,
  PAID,
  LINKED,
  TRACKING,
  TRACKING_EPSILON,
  COMPLETED,
  CANCELLED,
  LOW_COVERAGE,
  CODE_EXPIRED,
  EXPIRED_PIX,
];

async function renderList(kind: "active" | "history", loads: Load[]): Promise<void> {
  const { store, http } = createTestStore({ session: SHIPPER_SESSION });
  http.script("GET /loads", { status: 200, body: { loads } });
  await renderWithAuth(store, {
    initialUrl: "/load-list-probe",
    routes: { "(app)/load-list-probe": () => <LoadList kind={kind} /> },
  });
}

async function pressChip(label: string): Promise<void> {
  await fireEvent.press(screen.getByRole("radio", { name: label }));
  await flush();
}

async function search(text: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText("Buscar por nome ou endereço"), text);
  await flush();
}

function expectVisible(names: string[]): void {
  for (const name of names) {
    expect(screen.getByText(name)).toBeOnTheScreen();
  }
}

function expectHidden(names: string[]): void {
  for (const name of names) {
    expect(screen.queryByText(name)).toBeNull();
  }
}

describe("AC-04.1 — Lista: filtros e busca", () => {
  it("AC-04.1 mostra os chips e um radiogroup com 'Todas' marcado no começo", async () => {
    await renderList("active", ACTIVE_LOADS);

    // The group itself is a container: RNTL only sees explicit labels on accessible hosts.
    expect(screen.getByLabelText("Filtrar cargas")).toHaveProp("accessibilityRole", "radiogroup");
    for (const label of ["Todas", "Aguardando Pix", "Esperando motorista", "Em rastreio"]) {
      expect(screen.getByRole("radio", { name: label })).toBeOnTheScreen();
    }
    expect(screen.getByRole("radio", { name: "Todas" })).toBeChecked();
  });

  it("AC-04.1 cada chip ativo mostra só as cargas da fase", async () => {
    await renderList("active", ACTIVE_LOADS);
    expectVisible(["Carga Alfa", "Carga Beta", "Carga Gama", "Carga Delta", "Carga Épsilon"]);
    expectHidden(["Carga Zeta", "Carga Eta", "Carga Teta", "Carga Iota", "Carga Kapa"]);

    await pressChip("Aguardando Pix");
    expect(screen.getByRole("radio", { name: "Aguardando Pix" })).toBeChecked();
    expectVisible(["Carga Alfa"]);
    expectHidden(["Carga Beta", "Carga Gama", "Carga Delta", "Carga Épsilon"]);

    await pressChip("Esperando motorista");
    expect(screen.getByRole("radio", { name: "Esperando motorista" })).toBeChecked();
    expectVisible(["Carga Beta", "Carga Gama"]);
    expectHidden(["Carga Alfa", "Carga Delta", "Carga Épsilon"]);

    await pressChip("Em rastreio");
    expect(screen.getByRole("radio", { name: "Em rastreio" })).toBeChecked();
    expectVisible(["Carga Delta", "Carga Épsilon"]);
    expectHidden(["Carga Alfa", "Carga Beta", "Carga Gama"]);

    await pressChip("Todas");
    expect(screen.getByRole("radio", { name: "Todas" })).toBeChecked();
    expectVisible(["Carga Alfa", "Carga Beta", "Carga Gama", "Carga Delta", "Carga Épsilon"]);
  });

  it("AC-04.1 o histórico mostra encerradas e Pix vencido, e os chips separam os desfechos", async () => {
    await renderList("history", ALL_LOADS);
    for (const label of ["Todas", "Entregues", "Canceladas", "Outras"]) {
      expect(screen.getByRole("radio", { name: label })).toBeOnTheScreen();
    }
    expectVisible(ALL_LOADS.map((load) => load.name ?? ""));

    await pressChip("Entregues");
    expectVisible(["Carga Zeta"]);
    expectHidden([
      "Carga Alfa",
      "Carga Beta",
      "Carga Gama",
      "Carga Delta",
      "Carga Épsilon",
      "Carga Eta",
      "Carga Teta",
      "Carga Iota",
      "Carga Kapa",
    ]);

    await pressChip("Canceladas");
    expectVisible(["Carga Eta"]);
    expectHidden([
      "Carga Alfa",
      "Carga Beta",
      "Carga Gama",
      "Carga Delta",
      "Carga Épsilon",
      "Carga Zeta",
      "Carga Teta",
      "Carga Iota",
      "Carga Kapa",
    ]);

    await pressChip("Outras");
    expectVisible(["Carga Teta", "Carga Iota", "Carga Kapa"]);
    expectHidden([
      "Carga Alfa",
      "Carga Beta",
      "Carga Gama",
      "Carga Delta",
      "Carga Épsilon",
      "Carga Zeta",
      "Carga Eta",
    ]);
  });

  it("AC-04.1 busca por nome e pelos dois endereços, sem maiúsculas nem acentos", async () => {
    await renderList("active", ALL_LOADS);

    await search("sao paulo");
    expectVisible(["Carga Alfa"]);
    expectHidden(["Carga Beta", "Carga Gama", "Carga Delta", "Carga Épsilon"]);

    await search("paulista");
    expectVisible(["Carga Alfa"]);
    expectHidden(["Carga Beta", "Carga Gama", "Carga Delta", "Carga Épsilon"]);

    await search("porto alegre");
    expectVisible(["Carga Gama"]);
    expectHidden(["Carga Alfa", "Carga Beta", "Carga Delta", "Carga Épsilon"]);

    await search("BETA");
    expectVisible(["Carga Beta"]);
    expectHidden(["Carga Alfa", "Carga Gama", "Carga Delta", "Carga Épsilon"]);

    await search("epsilon");
    expectVisible(["Carga Épsilon"]);
    expectHidden(["Carga Alfa", "Carga Beta", "Carga Gama", "Carga Delta"]);

    await search("");
    expectVisible(["Carga Alfa", "Carga Beta", "Carga Gama", "Carga Delta", "Carga Épsilon"]);
  });

  it("AC-04.1 a busca combina com o chip escolhido", async () => {
    await renderList("active", ALL_LOADS);
    await pressChip("Esperando motorista");
    await search("gama");

    expectVisible(["Carga Gama"]);
    expectHidden(["Carga Beta", "Carga Alfa", "Carga Delta", "Carga Épsilon"]);
  });

  it("AC-04.1 mostra 'Nenhuma carga neste filtro.' quando há cargas e nenhuma passa", async () => {
    await renderList("active", [AWAITING, PAID]);

    await pressChip("Em rastreio");
    expect(screen.getByText("Nenhuma carga neste filtro.")).toBeOnTheScreen();
    expectHidden(["Carga Alfa", "Carga Beta"]);

    await pressChip("Todas");
    await search("inexistente");
    expect(screen.getByText("Nenhuma carga neste filtro.")).toBeOnTheScreen();
    expectHidden(["Carga Alfa", "Carga Beta"]);
  });
});

describe("AC-04.1 — filterLoads e LOAD_CHIPS", () => {
  const names = (loads: Load[]): (string | null)[] => loads.map((load) => load.name);

  it("AC-04.1 expõe os chips de ativas e de histórico com os rótulos fixos", () => {
    expect(LOAD_CHIPS.active.map(({ id, label }) => [id, label])).toEqual([
      ["all", "Todas"],
      ["awaiting_payment", "Aguardando Pix"],
      ["waiting_driver", "Esperando motorista"],
      ["tracking", "Em rastreio"],
    ]);
    expect(LOAD_CHIPS.history.map(({ id, label }) => [id, label])).toEqual([
      ["all", "Todas"],
      ["delivered", "Entregues"],
      ["cancelled", "Canceladas"],
      ["other", "Outras"],
    ]);
  });

  it("AC-04.1 filtra as cargas ativas por fase, mantendo a ordem", () => {
    expect(names(filterLoads(ALL_LOADS, "active", "all", ""))).toEqual([
      "Carga Alfa",
      "Carga Beta",
      "Carga Gama",
      "Carga Delta",
      "Carga Épsilon",
    ]);
    expect(names(filterLoads(ALL_LOADS, "active", "awaiting_payment", ""))).toEqual(["Carga Alfa"]);
    expect(names(filterLoads(ALL_LOADS, "active", "waiting_driver", ""))).toEqual([
      "Carga Beta",
      "Carga Gama",
    ]);
    expect(names(filterLoads(ALL_LOADS, "active", "tracking", ""))).toEqual([
      "Carga Delta",
      "Carga Épsilon",
    ]);
  });

  it("AC-04.1 separa o histórico em entregues, canceladas e outras", () => {
    expect(names(filterLoads(ALL_LOADS, "history", "all", ""))).toEqual([
      "Carga Alfa",
      "Carga Beta",
      "Carga Gama",
      "Carga Delta",
      "Carga Épsilon",
      "Carga Zeta",
      "Carga Eta",
      "Carga Teta",
      "Carga Iota",
      "Carga Kapa",
    ]);
    expect(names(filterLoads(ALL_LOADS, "history", "delivered", ""))).toEqual(["Carga Zeta"]);
    expect(names(filterLoads(ALL_LOADS, "history", "cancelled", ""))).toEqual(["Carga Eta"]);
    expect(names(filterLoads(ALL_LOADS, "history", "other", ""))).toEqual([
      "Carga Teta",
      "Carga Iota",
      "Carga Kapa",
    ]);
  });

  it("AC-04.1 busca no nome e nos dois endereços ignorando caixa e acentos", () => {
    expect(names(filterLoads(ALL_LOADS, "active", "all", "sao paulo"))).toEqual(["Carga Alfa"]);
    expect(names(filterLoads(ALL_LOADS, "active", "all", "paulista"))).toEqual(["Carga Alfa"]);
    expect(names(filterLoads(ALL_LOADS, "active", "all", "porto alegre"))).toEqual(["Carga Gama"]);
    expect(names(filterLoads(ALL_LOADS, "active", "all", "BETA"))).toEqual(["Carga Beta"]);
    expect(names(filterLoads(ALL_LOADS, "active", "all", "epsilon"))).toEqual(["Carga Épsilon"]);
    expect(names(filterLoads(ALL_LOADS, "active", "all", "carga"))).toEqual([
      "Carga Alfa",
      "Carga Beta",
      "Carga Gama",
      "Carga Delta",
      "Carga Épsilon",
    ]);
  });
});
