import { type AccountDeletionBlockingStatus, type AuthUser, formatCents } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import type { ClientError } from "@/api/client";
import {
  advance,
  createTestStore,
  DRIVER,
  DRIVER_AGAIN,
  DRIVER_SESSION,
  type FetchCall,
  flush,
  fromOutside,
  type Reply,
  renderWithAuth,
  SHIPPER,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";
import { activeLoadMessage } from "./active-load-message";
import { DELETION_UNCONFIRMED, deletionErrorMessage } from "./delete-account-screen";

const DELETE = "POST /auth/account/delete";
const ME = "GET /auth/me";
const LOGOUT = "POST /auth/logout";
const PASSWORD = "segredo-123";
const NO_CONTENT: Reply = { status: 204 };
const NEUTRAL = "Não foi possível concluir. Tente de novo.";
const DELETED = "Sua conta foi excluída.";
const EXPIRED = "Sua sessão terminou. Entre de novo.";
const PASSWORD_LABEL = "Para confirmar, digite a sua senha";
const NOTICE_LINES = [
  "Ao excluir a conta:",
  "Apagamos o seu nome, e-mail e senha, e você sai do Rastreio Fácil em todos os aparelhos.",
  "As cargas e os registros de pagamento ficam guardados pelo prazo da lei, ligados a um código interno, e não ao seu nome.",
  "Não dá para desfazer. O seu e-mail fica livre para criar uma conta nova.",
] as const;

const balanceRefusal = (balanceCents: number): Reply => ({
  status: 409,
  body: { code: "balance_not_acknowledged", balanceCents },
});

const walletBalanceRefusal = (
  availableCents: number,
  pendingCents: number,
  releasesAt: string | null,
): Reply => ({
  status: 409,
  body: { code: "wallet_balance", availableCents, pendingCents, releasesAt },
});

const CLOSING_WALLET = {
  availableCents: 300,
  pendingCents: 0,
  expectedCents: 0,
  emailVerified: true,
  payout: { cpf: "***.982.247-**", pixKeyType: "email", pixKey: "a***@example.com" },
  blockedUntil: null,
  feeCents: 0,
  history: [],
};

// Rules 2.6 and 13: nothing of the screen reaches a log, on success or on error.
const LOGS = ["log", "info", "warn", "error", "debug"] as const;
let logSpies: jest.SpyInstance[] = [];

beforeEach(() => {
  logSpies = LOGS.map((name) => jest.spyOn(console, name).mockImplementation(() => {}));
});

afterEach(() => {
  const logged = logSpies.flatMap((spy) => spy.mock.calls);
  for (const spy of logSpies) {
    spy.mockRestore();
  }
  expect(logged).toEqual([]);
});

type T = ReturnType<typeof createTestStore>;

/** /delete-account open, signed in; the hydrate's /auth/me stays unanswered (offline). */
async function openDeletion(options: { session?: typeof DRIVER_SESSION; tabs?: boolean } = {}) {
  const t = createTestStore({ session: options.session ?? DRIVER_SESSION, tabs: options.tabs });
  const result = await renderWithAuth(t.store, { initialUrl: "/delete-account" });
  return { ...t, result };
}

const button = () => screen.getByRole("button", { name: /^(Excluir conta|Excluindo…)$/ });
const passwordField = () => screen.getByLabelText(PASSWORD_LABEL);
const checkbox = (name: string) => screen.getByRole("checkbox", { name });

async function typePassword(text = PASSWORD) {
  await fireEvent.changeText(passwordField(), text);
}

async function press() {
  await fireEvent.press(button());
  await flush();
}

/** Types the password, sends, and returns the held request. */
async function sendHeld(t: T): Promise<FetchCall> {
  t.http.script(DELETE, "hold");
  await typePassword();
  await press();
  const held = t.http.callsTo(DELETE)[0];
  if (held === undefined) throw new Error("no POST");
  return held;
}

async function answer(call: FetchCall | undefined, reply: Exclude<Reply, "hold">) {
  await act(async () => call?.answer(reply));
  await flush();
}

/** Every text of the rendered tree, in order. */
function flatText(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(flatText).join("\n");
  if (node !== null && typeof node === "object" && "children" in node) {
    return flatText((node as { children: unknown }).children);
  }
  return "";
}

describe("deletionErrorMessage", () => {
  const api = (status: number, error: unknown, retryAfterSeconds: number | null = null) =>
    ({ kind: "api", status, error, retryAfterSeconds }) as ClientError;

  it.each<[string, ClientError, AuthUser["role"], string | null]>([
    ["403", api(403, { code: "invalid_credentials" }), "driver", "Senha incorreta."],
    ["401", api(401, { code: "unauthorized" }), "driver", NEUTRAL],
    [
      "429",
      api(429, { code: "too_many_attempts" }, 720),
      "driver",
      "Muitas tentativas. Tente de novo em 12 minutos.",
    ],
    [
      "503",
      api(503, { code: "service_unavailable" }, 1),
      "shipper",
      "O serviço está ocupado. Tente de novo em alguns segundos.",
    ],
    [
      "400 (under the field)",
      api(400, { code: "invalid_body", fields: ["password"] }),
      "driver",
      null,
    ],
    [
      "409 withdrawal_pending",
      api(409, { code: "withdrawal_pending" }),
      "driver",
      "Há um saque em processamento. Espere ele terminar.",
    ],
    [
      "409 wallet_balance (handled by the screen)",
      api(409, { code: "wallet_balance", availableCents: 300, pendingCents: 0, releasesAt: null }),
      "driver",
      null,
    ],
    ["network", { kind: "network" }, "driver", DELETION_UNCONFIRMED],
    ["unexpected", { kind: "unexpected", status: 502 }, "shipper", DELETION_UNCONFIRMED],
  ])("%s", (_name, error, role, text) => {
    expect(deletionErrorMessage(error, role)).toBe(text);
  });
});

describe("Excluir conta: before sending (rules 2.5 and 11, AC-03.9)", () => {
  it("AC-03.9 every line of what happens comes before the field and the button", async () => {
    await openDeletion();
    expect(NOTICE_LINES).toHaveLength(4);
    const text = flatText(screen.toJSON());
    const field = text.indexOf(PASSWORD_LABEL);
    const submit = text.lastIndexOf("Excluir conta");
    let previous = -1;
    for (const line of NOTICE_LINES) {
      expect(screen.getByText(line)).toBeOnTheScreen();
      const index = text.indexOf(line);
      expect(index).toBeGreaterThan(previous);
      expect(index).toBeLessThan(field);
      expect(index).toBeLessThan(submit);
      previous = index;
    }
  });

  it("AC-03.9 the field has the confirm label, current-password hints and starts empty", async () => {
    await openDeletion();
    const field = passwordField();
    expect(field.props.value).toBe("");
    expect(field.props.autoComplete).toBe("current-password");
    expect(field.props.textContentType).toBe("password");
  });

  it("nothing sent on opening; an empty password → Digite a senha., no POST", async () => {
    const t = await openDeletion();
    expect(t.http.callsTo(DELETE)).toHaveLength(0);
    await press();
    expect(screen.getByText("Digite a senha.")).toBeOnTheScreen();
    expect(t.http.callsTo(DELETE)).toHaveLength(0);
  });
});

describe("Excluir conta: the 204 (rule 3)", () => {
  it("body and token of A; the device cleared, no /auth/logout; the login says the account was deleted", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, NO_CONTENT);
    await typePassword();
    await press();
    const [sent, ...others] = t.http.callsTo(DELETE);
    expect(others).toEqual([]);
    expect(JSON.parse(sent?.init.body ?? "")).toEqual({ password: PASSWORD });
    expect(sent?.init.headers.Authorization).toBe(`Bearer ${DRIVER_SESSION.token}`);
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    // The key the other tabs hear is empty: they sign out (step 3 of the re-read, plan 0013,
    // "step 3: the other tab signed out" in session-store.test.ts).
    expect(t.session.current()).toBeNull();
    expect(t.owner.current()).toBeNull();
    expect(t.http.callsTo(LOGOUT)).toHaveLength(0);
    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent(DELETED);
  });

  it("no signal: a new token of A stored meanwhile does not abort it; the 204 still deletes", async () => {
    const t = await openDeletion({ tabs: true });
    const held = await sendHeld(t);
    await fromOutside(async () => t.session.otherTab.write(DRIVER_AGAIN));
    expect(t.store.getToken()).toBe(DRIVER_AGAIN.token);
    expect(held.init.signal.aborted).toBe(false);
    await answer(held, NO_CONTENT);
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    expect(t.session.current()).toBeNull();
    expect(t.owner.current()).toBeNull();
  });

  it("another account already adopted: B stays signed in at /, no notice; the POST went with A's token", async () => {
    const t = await openDeletion({ tabs: true });
    const held = await sendHeld(t);
    await fromOutside(async () => t.session.otherTab.write(SHIPPER_SESSION));
    expect(screen).toHavePathname("/");
    await answer(held, NO_CONTENT);
    expect(t.store.getState()).toEqual({ status: "signedIn", user: SHIPPER });
    expect(t.session.current()).toEqual(SHIPPER_SESSION);
    expect(screen).toHavePathname("/");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(held.init.headers.Authorization).toBe(`Bearer ${DRIVER_SESSION.token}`);
  });

  it("another account stored but not read yet: B's session and the owner stay; then B signed in, no notice", async () => {
    const t = await openDeletion({ tabs: true });
    const held = await sendHeld(t);
    t.session.otherTab.write(SHIPPER_SESSION, { notify: false });
    await answer(held, NO_CONTENT);
    expect(t.session.current()).toEqual(SHIPPER_SESSION);
    expect(t.owner.current()).toBe(DRIVER.id); // not cleared by this tab
    await flush();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: SHIPPER });
    expect(screen).toHavePathname("/");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("back during the send: the 204 still signs out with the notice and clears the device", async () => {
    const t = await openDeletion();
    const held = await sendHeld(t);
    await act(async () => {
      router.back();
    });
    await flush();
    expect(screen).toHavePathname("/");
    await answer(held, NO_CONTENT);
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    expect(t.session.current()).toBeNull();
    expect(t.owner.current()).toBeNull();
  });

  it("two taps send once; the field off and Excluindo… while sending", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, "hold");
    await typePassword();
    await fireEvent.press(button());
    await fireEvent.press(button());
    await flush();
    expect(t.http.callsTo(DELETE)).toHaveLength(1);
    expect(button()).toHaveTextContent("Excluindo…");
    expect(button()).toBeDisabled();
    expect(passwordField().props.editable).toBe(false);
  });
});

describe("Excluir conta: refusals (rules 2.5 and 11)", () => {
  it("403 → Senha incorreta.; still in, the password kept, a new try sends again", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, { status: 403, body: { code: "invalid_credentials" } });
    await typePassword();
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent("Senha incorreta.");
    expect(t.store.getState().status).toBe("signedIn");
    expect(screen).toHavePathname("/delete-account");
    expect(passwordField().props.value).toBe(PASSWORD);
    t.http.script(DELETE, NO_CONTENT);
    await press();
    expect(t.http.callsTo(DELETE)).toHaveLength(2);
    expect(screen).toHavePathname("/login");
  });

  it("429 with Retry-After 720: the wait, off, one POST; after the wait, on and the text gone", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, {
      status: 429,
      body: { code: "too_many_attempts" },
      headers: { "Retry-After": "720" },
    });
    await typePassword();
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Muitas tentativas. Tente de novo em 12 minutos.",
    );
    expect(button()).toBeDisabled();
    await advance(720_000);
    expect(button()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(t.http.callsTo(DELETE)).toHaveLength(1);
  });

  it("503 → the default text, off for 1 s; still in", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, { status: 503, body: { code: "service_unavailable" } });
    await typePassword();
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "O serviço está ocupado. Tente de novo em alguns segundos.",
    );
    expect(button()).toBeDisabled();
    await advance(1_000);
    expect(button()).toBeEnabled();
    expect(t.store.getState().status).toBe("signedIn");
  });

  it("400 invalid_body with password → the text under the field", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, { status: 400, body: { code: "invalid_body", fields: ["password"] } });
    await typePassword();
    await press();
    expect(screen.getByText("Confira a senha.")).toBeOnTheScreen();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Excluir conta: saldo and crédito (AC-03.9, AC-27.8)", () => {
  it("AC-27.8 driver with available balance: wallet text, Sacar tudo, no acknowledgement and no checkbox", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, walletBalanceRefusal(300, 0, null));
    await typePassword();
    await press();

    expect(t.http.callsTo(DELETE)).toHaveLength(1);
    expect(JSON.parse(t.http.callsTo(DELETE)[0]?.init.body ?? "")).toEqual({
      password: PASSWORD,
    });
    expect(
      screen.getByText(
        `Você tem ${formatCents(300)} na carteira. Saque tudo antes de excluir a conta.`,
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Sacar tudo" })).toBeOnTheScreen();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(button()).toBeEnabled();
  });

  it("AC-27.8 Sacar tudo opens the closing withdrawal on the wallet", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, walletBalanceRefusal(300, 0, null));
    t.http.script("GET /driver/wallet", { status: 200, body: CLOSING_WALLET });
    await typePassword();
    await press();

    await fireEvent.press(screen.getByRole("button", { name: "Sacar tudo" }));
    await flush();
    await flush();

    expect(screen).toHavePathname("/wallet");
    expect(screen.getByText(/^Sacar R\$\s3,00\?$/)).toBeOnTheScreen();
    expect(screen.getByText("Sem taxa")).toBeOnTheScreen();
  });

  it("AC-27.8 after the closing withdrawal, the deletion can be tried again", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, walletBalanceRefusal(300, 0, null), NO_CONTENT);
    t.http.script("GET /driver/wallet", { status: 200, body: CLOSING_WALLET });
    t.http.script("POST /driver/wallet/withdrawals", {
      status: 200,
      body: { ...CLOSING_WALLET, availableCents: 0 },
    });
    await typePassword();
    await press();

    await fireEvent.press(screen.getByRole("button", { name: "Sacar tudo" }));
    await flush();
    await flush();
    expect(screen).toHavePathname("/wallet");

    await fireEvent.press(screen.getByRole("button", { name: "Confirmar saque" }));
    await flush();
    await flush();
    await flush();
    expect(screen).toHavePathname("/delete-account");

    if (passwordField().props.value === "") {
      await typePassword();
    }
    await press();
    expect(t.http.callsTo(DELETE)).toHaveLength(2);
    expect(screen).toHavePathname("/login");
  });

  it("AC-27.8 driver with pending balance: shows the total and the release date, without Sacar tudo", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, walletBalanceRefusal(300, 700, "2099-12-23T12:00:00.000Z"));
    await typePassword();
    await press();

    expect(t.http.callsTo(DELETE)).toHaveLength(1);
    expect(
      screen.getByText(
        `Você tem ${formatCents(1000)} a receber. Você poderá sacar e excluir a conta a partir de 23/12.`,
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Sacar tudo" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("AC-27.8 driver with pending balance and no release date: omits the date gracefully, without Sacar tudo", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, walletBalanceRefusal(300, 700, null));
    await typePassword();
    await press();

    expect(
      screen.getByText(
        `Você tem ${formatCents(1000)} a receber. Você poderá sacar e excluir a conta quando esse valor for liberado.`,
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Sacar tudo" })).toBeNull();
  });

  it("AC-03.9 shipper with crédito: warning without Ir para a carteira; the button enables only with the acceptance and sends it", async () => {
    const VALUE = formatCents(1500);
    const t = await openDeletion({ session: SHIPPER_SESSION });
    t.http.script(DELETE, balanceRefusal(1500), NO_CONTENT);
    await typePassword();
    await press();

    expect(t.http.callsTo(DELETE)).toHaveLength(1);
    expect(JSON.parse(t.http.callsTo(DELETE)[0]?.init.body ?? "")).toEqual({
      password: PASSWORD,
    });
    expect(screen.getByText(`Você tem ${VALUE} de crédito`)).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Para receber de volta por Pix, fale com o suporte antes de excluir (o contato está nos Termos de uso). Se excluir sem pedir a devolução, você perde esse valor.",
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText("Ir para a carteira")).toBeNull();
    const acceptance = checkbox(`Aceito perder ${VALUE} de crédito`);
    expect(acceptance).not.toBeChecked();
    expect(button()).toBeDisabled();

    await fireEvent.press(button()); // disabled: no new POST
    await flush();
    expect(t.http.callsTo(DELETE)).toHaveLength(1);

    await fireEvent.press(acceptance);
    expect(checkbox(`Aceito perder ${VALUE} de crédito`)).toBeChecked();
    expect(button()).toBeEnabled();

    await fireEvent.press(button());
    await flush();
    const calls = t.http.callsTo(DELETE);
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[1]?.init.body ?? "")).toEqual({
      password: PASSWORD,
      acknowledgeBalanceLoss: true,
    });
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    expect(screen).toHavePathname("/login");
  });
});

describe("Excluir conta: active load blocks deletion (AC-03.9)", () => {
  const BLOCKING: readonly [string, typeof DRIVER_SESSION, AccountDeletionBlockingStatus][] = [
    ["driver, tracking", DRIVER_SESSION, "tracking"],
    ["driver, linked", DRIVER_SESSION, "linked"],
    ["shipper, awaiting_payment", SHIPPER_SESSION, "awaiting_payment"],
    ["shipper, paid", SHIPPER_SESSION, "paid"],
    ["shipper, linked", SHIPPER_SESSION, "linked"],
    ["shipper, tracking", SHIPPER_SESSION, "tracking"],
  ];

  it.each(BLOCKING)(
    "AC-03.9 409 active_load %s → Carga em andamento, the text of the situation, Ver cargas and still in",
    async (_name, session, status) => {
      const t = await openDeletion({ session });
      t.http.script(DELETE, { status: 409, body: { code: "active_load", loadStatus: status } });
      await typePassword();
      await press();

      expect(screen.getByText("Carga em andamento")).toBeOnTheScreen();
      expect(screen.getByText(activeLoadMessage(session.user.role, status))).toBeOnTheScreen();
      expect(screen.queryByText(/96 horas/)).toBeNull();
      expect(screen.getByText("Ver cargas")).toBeOnTheScreen();
      expect(t.store.getState().status).toBe("signedIn");
      expect(screen).toHavePathname("/delete-account");
      expect(t.http.callsTo(DELETE)).toHaveLength(1);

      await fireEvent.press(screen.getByText("Ver cargas"));
      await flush();
      expect(screen).toHavePathname("/");
    },
  );
});

describe("Excluir conta: no answer (finding 1 of security-privacy)", () => {
  it.each<[string, Exclude<Reply, "hold">]>([
    ["no network", "network"],
    ["an unexpected body", { status: 502, body: { nope: true } }],
  ])(
    "%s → the unconfirmed text and one /auth/me; its 200 keeps the account in",
    async (_name, reply) => {
      const t = await openDeletion();
      const n = t.http.callsTo(ME).length;
      t.http.script(DELETE, reply);
      await typePassword();
      await press();
      expect(screen.getByRole("alert")).toHaveTextContent(DELETION_UNCONFIRMED);
      const me = t.http.callsTo(ME);
      expect(me).toHaveLength(n + 1);
      await answer(me.at(-1), { status: 200, body: { user: DRIVER } });
      expect(t.store.getState().status).toBe("signedIn");
      expect(screen).toHavePathname("/delete-account");
    },
  );

  it("the 15 s timeout → the unconfirmed text, one /auth/me; its 401 → the login with session_expired", async () => {
    const t = await openDeletion();
    const n = t.http.callsTo(ME).length;
    const held = await sendHeld(t);
    await advance(15_000);
    expect(held.init.signal.aborted).toBe(true);
    await answer(held, "network"); // what a real fetch does once aborted
    expect(screen.getByRole("alert")).toHaveTextContent(DELETION_UNCONFIRMED);
    const me = t.http.callsTo(ME);
    expect(me).toHaveLength(n + 1);
    await answer(me.at(-1), { status: 401, body: { code: "unauthorized" } });
    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent(EXPIRED);
  });
});

describe("Excluir conta: the 401 contract (plans 0015 and 0017)", () => {
  it("no newer session: the neutral text first, never the session text; then the login", async () => {
    const t = await openDeletion();
    const read = t.session.holdNextRead();
    t.http.script(DELETE, { status: 401, body: { code: "unauthorized" } });
    await typePassword();
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(NEUTRAL);
    expect(screen.queryByText(/Sua sessão terminou/)).toBeNull();
    expect(t.store.getState().status).toBe("signedIn");
    await act(async () => read.open());
    await flush();
    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent(EXPIRED);
  });

  it("another tab stored a new token of A: adopted, still here with the neutral text", async () => {
    const t = await openDeletion({ tabs: true });
    t.session.otherTab.write(DRIVER_AGAIN, { notify: false });
    t.http.script(DELETE, { status: 401, body: { code: "unauthorized" } });
    await typePassword();
    await press();
    await flush(); // the adoption ends
    expect(t.store.getToken()).toBe(DRIVER_AGAIN.token);
    expect(t.store.getState().status).toBe("signedIn");
    expect(screen).toHavePathname("/delete-account");
    expect(screen.getByRole("alert")).toHaveTextContent(NEUTRAL);
    expect(screen.queryByText(/Sua sessão terminou/)).toBeNull();
  });
});

describe("Excluir conta: privacy (rules 2.6 and 13)", () => {
  it("the password is in no route nor navigation state, on error and on success", async () => {
    const t = await openDeletion();
    t.http.script(DELETE, { status: 403, body: { code: "invalid_credentials" } }, NO_CONTENT);
    await typePassword();
    await press();
    expect(t.result.getPathnameWithParams()).toBe("/delete-account");
    expect(t.result.getSearchParams()).toEqual({});
    expect(JSON.stringify(t.result.getRouterState())).not.toContain(PASSWORD);
    await press();
    expect(t.result.getPathnameWithParams()).toBe("/login");
    expect(t.result.getSearchParams()).toEqual({});
    expect(JSON.stringify(t.result.getRouterState())).not.toContain(PASSWORD);
  });
});
