import type { DriverLoadResult } from "@rastreio/shared";
import { render, screen } from "@testing-library/react-native";
import { LoadResult } from "./load-result";

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const ADDRESS = "Porto de Santos";
const ENDED_AT = new Date(2026, 11, 18, 14, 5, 0).toISOString();
const AVAILABLE_AT = new Date(2026, 11, 19, 8, 0, 0).toISOString();

const COMPLETED_RECEIPT: DriverLoadResult = {
  loadId: LOAD_ID,
  outcome: "completed",
  closedBy: "receipt",
  availableAt: AVAILABLE_AT,
  rewardCents: 700,
  endedAt: ENDED_AT,
  dropoffAddress: ADDRESS,
};

const COMPLETED_SHIPPER: DriverLoadResult = {
  loadId: LOAD_ID,
  outcome: "completed",
  closedBy: "shipper",
  availableAt: AVAILABLE_AT,
  rewardCents: 700,
  endedAt: ENDED_AT,
  dropoffAddress: ADDRESS,
};

const COMPLETED_NO_AVAILABLE_AT: DriverLoadResult = {
  loadId: LOAD_ID,
  outcome: "completed",
  closedBy: "receipt",
  rewardCents: 700,
  endedAt: ENDED_AT,
  dropoffAddress: ADDRESS,
};

const CORRECTED_BY_SUPPORT: DriverLoadResult = {
  loadId: LOAD_ID,
  outcome: "unproven_delivery",
  availableAt: AVAILABLE_AT,
  correctedBySupport: true,
  rewardCents: 700,
  endedAt: ENDED_AT,
  dropoffAddress: ADDRESS,
};

const INTERRUPTED: DriverLoadResult = {
  loadId: LOAD_ID,
  outcome: "interrupted",
  rewardCents: 0,
  endedAt: ENDED_AT,
  dropoffAddress: ADDRESS,
};

const UNPROVEN: DriverLoadResult = {
  loadId: LOAD_ID,
  outcome: "unproven_delivery",
  rewardCents: 0,
  endedAt: ENDED_AT,
  dropoffAddress: ADDRESS,
};

const RELEASED: DriverLoadResult = {
  loadId: LOAD_ID,
  outcome: "released",
  rewardCents: 0,
  endedAt: ENDED_AT,
  dropoffAddress: ADDRESS,
};

const CANCELLED: DriverLoadResult = {
  loadId: LOAD_ID,
  outcome: "cancelled",
  rewardCents: 0,
  endedAt: ENDED_AT,
  dropoffAddress: ADDRESS,
};

const LOW_COVERAGE: DriverLoadResult = {
  loadId: LOAD_ID,
  outcome: "low_coverage",
  rewardCents: 0,
  endedAt: ENDED_AT,
  dropoffAddress: ADDRESS,
};

function expectFooter(): void {
  expect(screen.getByText(ADDRESS)).toBeOnTheScreen();
  expect(screen.getByText("Encerrada em 18/12 às 14:05")).toBeOnTheScreen();
}

describe("AC-05.9 — Resultado", () => {
  it("completed closed by receipt shows the reward and when it is available", async () => {
    await render(<LoadResult result={COMPLETED_RECEIPT} />);

    expect(screen.getByRole("header", { name: "Carga concluída" })).toBeOnTheScreen();
    expect(screen.getByText(/R\$\s7,00/)).toBeOnTheScreen();
    expect(screen.getByText("seu prêmio")).toBeOnTheScreen();
    expect(screen.getByText("libera 19/12")).toBeOnTheScreen();
    expectFooter();
  });

  it("AC-14.6 completed closed by the shipper shows the confirmation and the reward", async () => {
    await render(<LoadResult result={COMPLETED_SHIPPER} />);

    expect(screen.getByRole("header", { name: "Carga concluída" })).toBeOnTheScreen();
    expect(screen.getByText("O embarcador confirmou a entrega.")).toBeOnTheScreen();
    expect(screen.getByText(/R\$\s7,00/)).toBeOnTheScreen();
    expect(screen.getByText("seu prêmio")).toBeOnTheScreen();
    expect(screen.getByText("libera 19/12")).toBeOnTheScreen();
    expectFooter();
  });

  it("completed without availableAt does not show when it is released", async () => {
    await render(<LoadResult result={COMPLETED_NO_AVAILABLE_AT} />);

    expect(screen.getByRole("header", { name: "Carga concluída" })).toBeOnTheScreen();
    expect(screen.getByText(/R\$\s7,00/)).toBeOnTheScreen();
    expect(screen.queryByText(/libera/)).toBeNull();
    expectFooter();
  });

  it("AC-28.6 corrected by support shows the confirmation with the reward and its release date", async () => {
    await render(<LoadResult result={CORRECTED_BY_SUPPORT} />);

    expect(
      screen.getByRole("header", { name: "Entrega confirmada pelo suporte" }),
    ).toBeOnTheScreen();
    expect(screen.getByText(/R\$\s7,00/)).toBeOnTheScreen();
    expect(screen.getByText("seu prêmio")).toBeOnTheScreen();
    expect(screen.getByText("libera 19/12")).toBeOnTheScreen();
    expect(screen.queryByRole("header", { name: "Entrega não comprovada" })).toBeNull();
    expectFooter();
  });

  it("interrupted shows R$ 0 and that another load can be taken", async () => {
    await render(<LoadResult result={INTERRUPTED} />);

    expect(screen.getByRole("header", { name: "Viagem interrompida" })).toBeOnTheScreen();
    expect(screen.getByText("R$ 0")).toBeOnTheScreen();
    expect(screen.getByText("Você já pode pegar outra carga.")).toBeOnTheScreen();
    expectFooter();
  });

  it("unproven_delivery explains the late receipt and that another load can be taken", async () => {
    await render(<LoadResult result={UNPROVEN} />);

    expect(screen.getByRole("header", { name: "Entrega não comprovada" })).toBeOnTheScreen();
    expect(
      screen.getByText("O canhoto não chegou a tempo. Você já pode pegar outra carga."),
    ).toBeOnTheScreen();
    expectFooter();
  });

  it("released explains that the code no longer works and shows no money value", async () => {
    await render(<LoadResult result={RELEASED} />);

    expect(screen.getByRole("header", { name: "Você saiu desta carga" })).toBeOnTheScreen();
    expect(
      screen.getByText("O código que você usou não vale mais. Você já pode pegar outra carga."),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/R\$/)).toBeNull();
    expectFooter();
  });

  it("cancelled explains that the shipper cancelled and another load can be taken", async () => {
    await render(<LoadResult result={CANCELLED} />);

    expect(screen.getByRole("header", { name: "Carga cancelada" })).toBeOnTheScreen();
    expect(
      screen.getByText("O embarcador cancelou esta carga. Você já pode pegar outra."),
    ).toBeOnTheScreen();
    expectFooter();
  });

  it("low_coverage shows the legacy rule title and that another load can be taken", async () => {
    await render(<LoadResult result={LOW_COVERAGE} />);

    expect(
      screen.getByRole("header", { name: "Encerrada sem prêmio (regra anterior)" }),
    ).toBeOnTheScreen();
    expect(screen.getByText("Você já pode pegar outra carga.")).toBeOnTheScreen();
    expectFooter();
  });
});
