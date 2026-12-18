import type { Wallet, WalletEntry } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import {
  createTestStore,
  DRIVER_SESSION,
  flush,
  type Reply,
  renderWithAuth,
} from "@/test/render-with-auth";

const ok = (body: unknown): Reply => ({ status: 200, body });

const REWARD_ID = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
const WITHDRAWAL_ID = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
const REVERSAL_ID = "4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f7a";

const WALLET: Wallet = {
  availableCents: 700,
  pendingCents: 0,
  expectedCents: 0,
  emailVerified: true,
  payout: { cpf: "***.982.247-**", pixKeyType: "email", pixKey: "a***@example.com" },
  blockedUntil: null,
  feeCents: 15,
  history: [],
};

const FUTURE_REWARD: WalletEntry = {
  id: REWARD_ID,
  kind: "reward",
  amountCents: 700,
  createdAt: "2026-12-18T10:00:00.000Z",
  availableAt: "2099-12-25T10:00:00.000Z",
  withdrawal: null,
};

const PROCESSING_WITHDRAWAL: WalletEntry = {
  id: WITHDRAWAL_ID,
  kind: "withdrawal",
  amountCents: -700,
  createdAt: "2026-12-18T12:00:00.000Z",
  availableAt: "2026-12-18T12:00:00.000Z",
  withdrawal: { status: "processing", feeCents: 15 },
};

const FAILED_WITHDRAWAL: WalletEntry = {
  ...PROCESSING_WITHDRAWAL,
  withdrawal: { status: "failed", feeCents: 15 },
};

const REVERSAL: WalletEntry = {
  id: REVERSAL_ID,
  kind: "withdrawal_reversal",
  amountCents: 700,
  createdAt: "2026-12-18T12:05:00.000Z",
  availableAt: "2026-12-18T12:05:00.000Z",
  withdrawal: { status: "failed", feeCents: 15 },
};

async function openWallet(wallet: Wallet) {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script("GET /driver/wallet", ok(wallet));
  await renderWithAuth(store, { initialUrl: "/wallet" });
  await flush();
  return { store, http };
}

describe("AC-05.10 — Saque de R$ 7", () => {
  it("AC-05.10 shows the balance, pending release, minimum and opens the withdrawal confirmation with fee", async () => {
    const { http } = await openWallet({
      ...WALLET,
      pendingCents: 700,
      history: [FUTURE_REWARD],
    });

    expect(screen.getByText("Disponível para saque")).toBeOnTheScreen();
    expect(screen.getAllByText(/^R\$\s7,00$/).length).toBeGreaterThan(0);
    expect(screen.getByText(/^R\$\s7,00 em espera · libera/)).toBeOnTheScreen();
    expect(screen.getByText(/^Saque mínimo de R\$\s7,00$/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: /^Sacar R\$\s7,00 por Pix$/ }));
    await flush();

    expect(screen.getByText(/^Sacar R\$\s7,00\?$/)).toBeOnTheScreen();
    expect(screen.getByText("Taxa do Pix")).toBeOnTheScreen();
    expect(screen.getByText(/^−\s*R\$\s0,15$/)).toBeOnTheScreen();
    expect(screen.getByText("Você recebe")).toBeOnTheScreen();
    expect(screen.getByText(/^R\$\s6,85$/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Confirmar saque" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen.queryByText(/^Sacar R\$\s7,00\?$/)).toBeNull();
    expect(http.callsTo("POST /driver/wallet/withdrawals")).toHaveLength(0);
  });

  it("AC-05.10 Confirmar saque sends the amount and fee and repeats the same requestId after a lost answer", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/wallet", ok(WALLET), ok(WALLET));
    http.script("POST /driver/wallet/withdrawals", "network", ok(WALLET));
    await renderWithAuth(store, { initialUrl: "/wallet" });
    await flush();

    await fireEvent.press(screen.getByRole("button", { name: /^Sacar R\$\s7,00 por Pix$/ }));
    await flush();

    const confirm = () => fireEvent.press(screen.getByRole("button", { name: "Confirmar saque" }));
    await confirm();
    await flush();
    await confirm();
    await flush();

    const calls = http.callsTo("POST /driver/wallet/withdrawals");
    expect(calls).toHaveLength(2);
    const [first, second] = calls.map(
      (call) => JSON.parse(call.init.body ?? "") as Record<string, unknown>,
    );
    expect(first).toMatchObject({ amountCents: 700, feeCents: 15, requestId: expect.any(String) });
    expect(typeof first?.requestId).toBe("string");
    expect(String(first?.requestId ?? "").length).toBeGreaterThan(0);
    expect(second).toEqual(first);
  });

  it("AC-05.10 409 quote_changed reloads the wallet and shows the new amounts in the open dialog", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script(
      "GET /driver/wallet",
      ok(WALLET),
      ok({ ...WALLET, availableCents: 900, feeCents: 20 }),
    );
    http.script("POST /driver/wallet/withdrawals", {
      status: 409,
      body: { code: "quote_changed" },
    });
    await renderWithAuth(store, { initialUrl: "/wallet" });
    await flush();

    await fireEvent.press(screen.getByRole("button", { name: /^Sacar R\$\s7,00 por Pix$/ }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Confirmar saque" }));
    await flush();
    await flush();

    expect(http.callsTo("GET /driver/wallet")).toHaveLength(2);
    expect(
      screen.getByText("O valor mudou. Confira o novo total antes de continuar."),
    ).toBeOnTheScreen();
    expect(screen.getByText(/^Sacar R\$\s9,00\?$/)).toBeOnTheScreen();
    expect(screen.getByText(/^R\$\s8,80$/)).toBeOnTheScreen();
  });

  it("AC-05.10 below the R$ 7 minimum explains the minimum and hides the Sacar button", async () => {
    await openWallet({ ...WALLET, availableCents: 600, feeCents: 15 });

    expect(screen.getByText(/^Saque mínimo de R\$\s7,00\.$/)).toBeOnTheScreen();
    expect(screen.queryAllByRole("button", { name: /Sacar/ })).toHaveLength(0);
  });

  it("AC-05.10 unverified e-mail blocks the withdrawal and offers Minha conta", async () => {
    await openWallet({ ...WALLET, emailVerified: false });

    expect(screen.getByText("Para sacar, confirme o seu e-mail em Minha conta.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Ir para Minha conta" })).toBeOnTheScreen();
  });

  it("AC-05.10 shows the processing withdrawal with the net amount", async () => {
    await openWallet({
      ...WALLET,
      availableCents: 0,
      history: [PROCESSING_WITHDRAWAL],
    });

    expect(screen.getByText(/^Saque em processamento: R\$\s6,85/)).toBeOnTheScreen();
  });

  it("AC-05.10 shows the failed withdrawal with the full refund and offers Trocar chave Pix", async () => {
    await openWallet({
      ...WALLET,
      availableCents: 700,
      history: [REVERSAL, FAILED_WITHDRAWAL],
    });

    expect(
      screen.getByText(
        /^Saque não concluído\. O Pix falhou e R\$\s7,00 voltou inteiro para o seu saldo\./,
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Trocar chave Pix" })).toBeOnTheScreen();
  });

  it("AC-05.10 lists the reward movement with its label and positive amount", async () => {
    await openWallet({ ...WALLET, history: [FUTURE_REWARD] });

    expect(screen.getByText("Prêmio de carga concluída")).toBeOnTheScreen();
    expect(screen.getByText(/^\+\s*R\$\s7,00$/)).toBeOnTheScreen();
  });

  it("AC-05.10 shows the empty history message when there are no movements", async () => {
    await openWallet({ ...WALLET, history: [] });

    expect(screen.getByText("Nada por aqui ainda.")).toBeOnTheScreen();
  });

  it("AC-05.10 Trocar chave Pix opens the form and Cancelar returns to the saved key view", async () => {
    await openWallet(WALLET);

    await fireEvent.press(screen.getByRole("button", { name: "Trocar chave Pix" }));
    await flush();

    expect(screen.getByLabelText("Chave Pix")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Cancelar" }));
    await flush();

    expect(screen.queryByLabelText("Chave Pix")).toBeNull();
    expect(screen.getByText("Chave Pix")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Trocar chave Pix" })).toBeOnTheScreen();
  });
});
