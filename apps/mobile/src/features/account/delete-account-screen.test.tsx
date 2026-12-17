import type { AuthUser } from "@rastreio/shared";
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
import {
  DELETION_NOTICE_LINES,
  DELETION_UNCONFIRMED,
  deletionErrorMessage,
} from "./delete-account-screen";

const DELETE = "POST /auth/account/delete";
const ME = "GET /auth/me";
const LOGOUT = "POST /auth/logout";
const PASSWORD = "segredo-123";
const NO_CONTENT: Reply = { status: 204 };
const NEUTRAL = "Não foi possível concluir. Tente de novo.";
const DELETED = "Sua conta foi excluída.";
const EXPIRED = "Sua sessão terminou. Entre de novo.";
const DRIVER_TRACKING =
  "Você tem uma carga em rastreio. Envie o canhoto para concluir a carga. Sem canhoto, ela termina sozinha em até 96 horas de rastreio, e você não recebe o prêmio. Depois, tente de novo.";
const SHIPPER_PAID =
  "Você tem uma carga que ainda não começou a ser rastreada. Cancele a carga para excluir a conta. Os R$ 15 viram crédito, que se perde com a exclusão.";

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
const passwordField = () => screen.getByLabelText("Senha");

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
      "409 driver tracking",
      api(409, { code: "active_load", loadStatus: "tracking" }),
      "driver",
      DRIVER_TRACKING,
    ],
    [
      "409 shipper paid",
      api(409, { code: "active_load", loadStatus: "paid" }),
      "shipper",
      SHIPPER_PAID,
    ],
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
    ["network", { kind: "network" }, "driver", DELETION_UNCONFIRMED],
    ["unexpected", { kind: "unexpected", status: 502 }, "shipper", DELETION_UNCONFIRMED],
  ])("%s", (_name, error, role, text) => {
    expect(deletionErrorMessage(error, role)).toBe(text);
  });
});

describe("Excluir conta: before sending (rules 2.5 and 11)", () => {
  it("every line of what happens comes before the field and the button", async () => {
    await openDeletion();
    expect(DELETION_NOTICE_LINES).toHaveLength(6);
    const text = flatText(screen.toJSON());
    const field = text.indexOf("Senha");
    const submit = text.lastIndexOf("Excluir conta");
    let previous = -1;
    for (const line of DELETION_NOTICE_LINES) {
      expect(screen.getByText(line)).toBeOnTheScreen();
      const index = text.indexOf(line);
      expect(index).toBeGreaterThan(previous);
      expect(index).toBeLessThan(field);
      expect(index).toBeLessThan(submit);
      previous = index;
    }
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

  it.each<[string, typeof DRIVER_SESSION, string, string]>([
    ["driver, tracking", DRIVER_SESSION, "tracking", DRIVER_TRACKING],
    ["shipper, paid", SHIPPER_SESSION, "paid", SHIPPER_PAID],
  ])("409 %s → the text of the role and status; still in", async (_name, session, status, text) => {
    const t = await openDeletion({ session });
    t.http.script(DELETE, { status: 409, body: { code: "active_load", loadStatus: status } });
    await typePassword();
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(t.store.getState().status).toBe("signedIn");
    expect(screen).toHavePathname("/delete-account");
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
