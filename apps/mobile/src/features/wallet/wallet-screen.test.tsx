import type { Wallet } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { createTestStore, DRIVER_SESSION, flush, renderWithAuth } from "@/test/render-with-auth";

const WALLET: Wallet = {
  availableCents: 1400,
  pendingCents: 0,
  expectedCents: 700,
  emailVerified: true,
  payout: { cpf: "***.982.247-**", pixKeyType: "email", pixKey: "a***@example.com" },
  blockedUntil: null,
  feeCents: 100,
  history: [],
};

it("shows the fee before confirming and repeats the requestId when the answer is lost", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script("GET /driver/wallet", { status: 200, body: WALLET });
  http.script("POST /driver/wallet/withdrawals", "network", { status: 200, body: WALLET });
  await renderWithAuth(store, { initialUrl: "/wallet" });

  expect(screen.getByText(/você\s+recebe R\$\s13,00/)).toBeOnTheScreen();
  const confirm = () => fireEvent.press(screen.getByRole("button", { name: "Confirmar saque" }));
  await confirm();
  await flush();
  await confirm();
  await flush();

  const [first, second] = http
    .callsTo("POST /driver/wallet/withdrawals")
    .map((call) => JSON.parse(call.init.body ?? ""));
  expect(first).toMatchObject({ amountCents: 1400, feeCents: 100 });
  expect(second).toEqual(first);
});
