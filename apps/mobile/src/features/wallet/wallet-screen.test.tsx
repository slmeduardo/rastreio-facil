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
  feeCents: 0,
  history: [],
};

const FUTURE_REWARD: WalletEntry = {
  id: REWARD_ID,
  kind: "reward",
  amountCents: 700,
  createdAt: "2026-12-18T10:00:00.000Z",
  availableAt: "2099-12-25T10:00:00.000Z",
  heldUntil: null,
  withdrawal: null,
};

const HELD_REWARD: WalletEntry = {
  ...FUTURE_REWARD,
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  availableAt: "2099-12-23T12:00:00.000Z",
  heldUntil: "2099-12-23T12:00:00.000Z",
};

const PROCESSING_WITHDRAWAL: WalletEntry = {
  id: WITHDRAWAL_ID,
  kind: "withdrawal",
  amountCents: -700,
  createdAt: "2026-12-18T12:00:00.000Z",
  availableAt: "2026-12-18T12:00:00.000Z",
  heldUntil: null,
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
  heldUntil: null,
  withdrawal: { status: "failed", feeCents: 15 },
};

async function openWallet(wallet: Wallet, url = "/wallet") {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script("GET /driver/wallet", ok(wallet));
  await renderWithAuth(store, { initialUrl: url });
  await flush();
  return { store, http };
}

describe("AC-05.10 — Saque de R$ 7", () => {
  it("AC-27.8 withdrawal with fee 0 shows Sem taxa and Você recebe equals the amount", async () => {
    const { http } = await openWallet({
      ...WALLET,
      pendingCents: 700,
      history: [FUTURE_REWARD],
    });

    expect(screen.getByText("Disponível para saque")).toBeOnTheScreen();
    expect(screen.getAllByText(/^R\$\s7,00$/).length).toBeGreaterThan(0);
    expect(screen.getByText(/^R\$\s7,00 em espera · libera 25\/12$/)).toBeOnTheScreen();
    expect(screen.getByText(/^Saque mínimo de R\$\s7,00$/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: /^Sacar R\$\s7,00 por Pix$/ }));
    await flush();

    expect(screen.getByText(/^Sacar R\$\s7,00\?$/)).toBeOnTheScreen();
    expect(screen.getByText("Sem taxa")).toBeOnTheScreen();
    expect(screen.queryByText("Taxa do Pix")).toBeNull();
    expect(screen.getByText("Você recebe")).toBeOnTheScreen();
    expect(screen.getAllByText(/^R\$\s7,00$/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Confirmar saque" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen.queryByText(/^Sacar R\$\s7,00\?$/)).toBeNull();
    expect(http.callsTo("POST /driver/wallet/withdrawals")).toHaveLength(0);
  });

  it("keeps the fee row for a non-zero fee (future providers)", async () => {
    await openWallet({ ...WALLET, feeCents: 15 });

    await fireEvent.press(screen.getByRole("button", { name: /^Sacar R\$\s7,00 por Pix$/ }));
    await flush();

    expect(screen.getByText("Taxa do Pix")).toBeOnTheScreen();
    expect(screen.getByText(/^−\s*R\$\s0,15$/)).toBeOnTheScreen();
    expect(screen.queryByText("Sem taxa")).toBeNull();
    expect(screen.getByText(/^R\$\s6,85$/)).toBeOnTheScreen();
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
    expect(first).toMatchObject({ amountCents: 700, feeCents: 0, requestId: expect.any(String) });
    expect(first).not.toHaveProperty("purpose");
    expect(typeof first?.requestId).toBe("string");
    expect(String(first?.requestId ?? "").length).toBeGreaterThan(0);
    expect(second).toEqual(first);
  });

  it("AC-27.8 closing withdrawal takes the whole balance below the minimum and sends account_closing", async () => {
    const { http } = await openWallet(
      { ...WALLET, availableCents: 300, history: [] },
      "/wallet?closing=closing-1",
    );

    expect(screen.queryByText(/^Saque mínimo de R\$\s7,00\.$/)).toBeNull();
    expect(screen.getByText(/^Sacar R\$\s3,00\?$/)).toBeOnTheScreen();
    expect(screen.getByText("Sem taxa")).toBeOnTheScreen();
    expect(screen.getByText("Você recebe")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Confirmar saque" }));
    await flush();

    const calls = http.callsTo("POST /driver/wallet/withdrawals");
    expect(calls).toHaveLength(1);
    const body = JSON.parse(calls[0]?.init.body ?? "") as Record<string, unknown>;
    expect(body).toMatchObject({
      amountCents: 300,
      feeCents: 0,
      purpose: "account_closing",
      requestId: expect.any(String),
    });
  });

  it("AC-27.8 reward under review shows Em análise até dd/mm and the automatic release note", async () => {
    await openWallet({
      ...WALLET,
      pendingCents: 700,
      history: [HELD_REWARD],
    });

    expect(screen.getByText("Em análise até 23/12")).toBeOnTheScreen();
    expect(screen.getByText("Liberado nessa data se não houver decisão.")).toBeOnTheScreen();
    expect(screen.getByText(/^R\$\s7,00 em espera · libera 23\/12$/)).toBeOnTheScreen();
  });

  it("AC-27.8 reward not held keeps the created date and effective release date", async () => {
    await openWallet({ ...WALLET, pendingCents: 700, history: [FUTURE_REWARD] });

    expect(screen.getByText("18/12 · libera 25/12")).toBeOnTheScreen();
    expect(screen.queryByText(/Em análise até/)).toBeNull();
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
    expect(screen.getByText("Taxa do Pix")).toBeOnTheScreen();
  });

  it("AC-05.10 below the R$ 7 minimum explains the minimum and hides the Sacar button", async () => {
    await openWallet({ ...WALLET, availableCents: 600 });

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

  it("Part 28 shows the new wallet kinds: forfeited reward, reserve credit and corrected reward", async () => {
    const reserveCredit: WalletEntry = {
      id: "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c",
      kind: "reserve_credit",
      amountCents: 3000,
      createdAt: "2026-12-18T12:10:00.000Z",
      availableAt: "2026-12-18T12:10:00.000Z",
      heldUntil: null,
      withdrawal: null,
    };
    const rewardForfeit: WalletEntry = {
      ...reserveCredit,
      id: "7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d",
      kind: "reward_forfeit",
      amountCents: -700,
    };
    const rewardCorrection: WalletEntry = {
      ...reserveCredit,
      id: "8b9c0d1e-2f3a-4b4c-8d5e-6f7a8b9c0d1e",
      kind: "reward_correction",
      amountCents: 700,
      availableAt: "2099-12-25T12:10:00.000Z",
    };
    await openWallet({
      ...WALLET,
      availableCents: 3700,
      history: [reserveCredit, rewardForfeit, rewardCorrection],
    });

    expect(screen.getByText("Crédito do fundo de reserva")).toBeOnTheScreen();
    expect(screen.getByText("Prêmio retido pelo suporte")).toBeOnTheScreen();
    expect(screen.getByText("Entrega confirmada pelo suporte")).toBeOnTheScreen();
    expect(screen.getByText(/^−\s*R\$\s7,00$/)).toBeOnTheScreen();
    expect(screen.getByText(/^\+\s*R\$\s30,00$/)).toBeOnTheScreen();
    expect(screen.getByText(/libera 25\/12/)).toBeOnTheScreen();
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
