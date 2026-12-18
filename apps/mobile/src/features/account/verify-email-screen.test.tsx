import { type AuthResponse, VERIFY_EMAIL_PATH } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import {
  LINK_INVALID_MESSAGE,
  LINK_MALFORMED_MESSAGE,
  LINK_TEXTS,
  noLinkMessage,
} from "@/links/link-messages";
import { linkTokens } from "@/links/link-token";
import { captureLink } from "@/test/link-capture";
import {
  advance,
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  flush,
  fromOutside,
  type Reply,
  renderWithAuth,
  SHIPPER,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";
import { VERIFY_SIGNED_OUT_HINT, VerifyEmailContent } from "./verify-email-screen";

const CONFIRM = "POST /auth/email-verification/confirm";
const ME = "GET /auth/me";
const TOKEN = `${"v".repeat(21)}-_${"V".repeat(20)}`;
const NEW_TOKEN = "n".repeat(43);
const REQUEST_NEW = "Pedir um novo link";
// AC-03.8: the notice before and after the confirmation; neutral about the account, never the
// email of the session (the link may be of another account).
const FOI_VOCE = "Foi você?";
const ONLY_YOURS =
  "Só confirme se foi você quem criou uma conta no Rastreio Fácil com este e-mail. Se não foi, feche esta página.";
const CONFIRM_WARNING = "Confirmar libera o saque da carteira.";
const VERIFIED_TITLE = "E-mail confirmado";
const VERIFIED_MESSAGE = "O e-mail deste link foi confirmado. Você já pode voltar.";
const VERIFIED_DRIVER_SESSION: AuthResponse = {
  ...DRIVER_SESSION,
  user: { ...DRIVER, emailVerified: true },
};

// Rules 2.6 and 13: nothing of the flow reaches a log, on success or on error.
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

/** The real routes with `/verify-email` drawing `VerifyEmailContent` for `platform`. */
async function openVerify(
  options: { session?: AuthResponse; platform?: string; tabs?: boolean } = {},
) {
  const t = createTestStore({ session: options.session ?? null, tabs: options.tabs });
  const platform = options.platform ?? "web";
  const result = await renderWithAuth(t.store, {
    initialUrl: VERIFY_EMAIL_PATH,
    routes: { "verify-email": () => <VerifyEmailContent platform={platform} /> },
  });
  return { ...t, result };
}

const button = () => screen.getByRole("button", { name: /^(Confirmar e-mail|Confirmando…)$/ });

async function confirm() {
  await fireEvent.press(button());
  await flush();
}

describe("VerifyEmailScreen: no request without a tap (contract, item 4)", () => {
  it.each([
    ["signed out", undefined],
    ["signed in", DRIVER_SESSION],
  ])("%s: nothing on mount, after a minute nor on a remount", async (_name, session) => {
    await captureLink(VERIFY_EMAIL_PATH, TOKEN);
    const first = await openVerify({ session });
    expect(button()).toBeOnTheScreen();
    await advance(60_000);
    expect(first.http.callsTo(CONFIRM)).toHaveLength(0);
    await first.result.unmount();
    const second = await openVerify({ session });
    expect(button()).toBeOnTheScreen();
    await advance(60_000);
    expect(second.http.callsTo(CONFIRM)).toHaveLength(0);
  });

  it("item 6: the warning comes before the button", async () => {
    await captureLink(VERIFY_EMAIL_PATH, TOKEN);
    await openVerify();
    const tree = JSON.stringify(screen.toJSON());
    expect(screen.getByText(FOI_VOCE)).toBeOnTheScreen();
    expect(screen.getByText(ONLY_YOURS)).toBeOnTheScreen();
    expect(tree.indexOf(ONLY_YOURS)).toBeGreaterThan(-1);
    // lastIndexOf: the first "Confirmar e-mail" is the screen title, in the bar above.
    expect(tree.indexOf(ONLY_YOURS)).toBeLessThan(tree.lastIndexOf('"Confirmar e-mail"'));
  });
});

describe("AC-03.8 — confirmar e-mail: the notice and the confirmation", () => {
  it("AC-03.8 signed out: Foi você? with este e-mail, the wallet line, nothing sent before the tap", async () => {
    await captureLink(VERIFY_EMAIL_PATH, TOKEN);
    const { http } = await openVerify();
    expect(screen.getByText(FOI_VOCE)).toBeOnTheScreen();
    expect(screen.getByText(ONLY_YOURS)).toBeOnTheScreen();
    expect(screen.getByText(CONFIRM_WARNING)).toBeOnTheScreen();
    expect(http.callsTo(CONFIRM)).toHaveLength(0);
    http.script(CONFIRM, { status: 204 });
    await confirm();
    expect(http.callsTo(CONFIRM)).toHaveLength(1);
    expect(screen.getByText(VERIFIED_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(VERIFIED_MESSAGE)).toBeOnTheScreen();
    expect(screen.getByText("Ir para o início")).toBeOnTheScreen();
  });

  it("AC-03.8 signed in as another account: the same neutral texts, never the session email", async () => {
    await captureLink(VERIFY_EMAIL_PATH, TOKEN);
    const { http } = await openVerify({ session: SHIPPER_SESSION });
    expect(screen.getByText(FOI_VOCE)).toBeOnTheScreen();
    expect(screen.getByText(ONLY_YOURS)).toBeOnTheScreen();
    expect(screen.getByText(CONFIRM_WARNING)).toBeOnTheScreen();
    expect(screen.queryByText(SHIPPER.email, { exact: false })).toBeNull();
    expect(screen.queryByText("b…@example.com", { exact: false })).toBeNull();
    expect(http.callsTo(CONFIRM)).toHaveLength(0);
    http.script(CONFIRM, { status: 204 });
    await confirm();
    expect(screen.getByText(VERIFIED_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(VERIFIED_MESSAGE)).toBeOnTheScreen();
    expect(screen.queryByText(SHIPPER.email, { exact: false })).toBeNull();
    expect(screen.queryByText("b…@example.com", { exact: false })).toBeNull();
    expect(screen.getByText("Ir para o início")).toBeOnTheScreen();
  });
});

describe("VerifyEmailScreen: the 204 (rule 3)", () => {
  it("signed out: { token } without Authorization, the confirmation, the link forgotten, no re-read", async () => {
    await captureLink(VERIFY_EMAIL_PATH, TOKEN);
    const { http, result } = await openVerify();
    http.script(CONFIRM, { status: 204 });
    await confirm();
    const [sent] = http.callsTo(CONFIRM);
    expect(JSON.parse(sent?.init.body ?? "")).toEqual({ token: TOKEN });
    expect(sent?.init.headers.Authorization).toBeUndefined();
    expect(screen.getByText(VERIFIED_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(VERIFIED_MESSAGE)).toBeOnTheScreen();
    expect(linkTokens.get(VERIFY_EMAIL_PATH)).toBeNull();
    expect(http.callsTo(ME)).toHaveLength(0);
    expect(JSON.stringify(result.getRouterState())).not.toContain(TOKEN);
    await fireEvent.press(screen.getByText("Ir para o início"));
    await flush();
    expect(screen).toHavePathname("/login");
  });

  it("signed in as A: the POST without Authorization; one re-read with A's token updates A", async () => {
    await captureLink(VERIFY_EMAIL_PATH, TOKEN);
    const { http, store } = await openVerify({ session: DRIVER_SESSION });
    const n = http.callsTo(ME).length;
    http.script(CONFIRM, { status: 204 });
    await confirm();
    expect(http.callsTo(CONFIRM)[0]?.init.headers.Authorization).toBeUndefined();
    const reads = http.callsTo(ME);
    expect(reads).toHaveLength(n + 1);
    expect(reads.at(-1)?.init.headers.Authorization).toBe(`Bearer ${DRIVER_SESSION.token}`);
    await act(async () =>
      reads.at(-1)?.answer({ status: 200, body: { user: VERIFIED_DRIVER_SESSION.user } }),
    );
    await flush();
    expect(store.getState()).toEqual({ status: "signedIn", user: VERIFIED_DRIVER_SESSION.user });
    expect(screen.getByText(VERIFIED_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(VERIFIED_MESSAGE)).toBeOnTheScreen();
    expect(screen.queryByText(DRIVER.email, { exact: false })).toBeNull();
    await fireEvent.press(screen.getByText("Ir para o início"));
    await flush();
    expect(screen).toHavePathname("/");
  });
});

describe("VerifyEmailScreen: link problems", () => {
  it.each(["web", "ios"])("no link on %s: its text, no button", async (platform) => {
    const { http } = await openVerify({ platform });
    expect(screen.getByText(noLinkMessage(platform, VERIFY_EMAIL_PATH))).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Confirmar e-mail" })).toBeNull();
    expect(http.calls).toHaveLength(0);
  });

  it("a cut link: the incomplete text, no button", async () => {
    await captureLink(VERIFY_EMAIL_PATH, TOKEN.slice(1));
    await openVerify();
    expect(screen.getByText(LINK_MALFORMED_MESSAGE)).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Confirmar e-mail" })).toBeNull();
  });

  it.each<[string, Reply, string, string | null]>([
    ["invalid_token", { status: 400, body: { code: "invalid_token" } }, LINK_INVALID_MESSAGE, null],
    [
      "429 with Retry-After 720",
      { status: 429, body: { code: "too_many_attempts" }, headers: { "Retry-After": "720" } },
      "Link inválido ou muitas tentativas. Tente de novo em 12 minutos ou peça um link novo.",
      null,
    ],
    [
      "invalid_body with token",
      { status: 400, body: { code: "invalid_body", fields: ["token"] } },
      LINK_MALFORMED_MESSAGE,
      TOKEN,
    ],
  ])(
    "%s: its text, no button; the link kept only when incomplete",
    async (_n, reply, text, kept) => {
      await captureLink(VERIFY_EMAIL_PATH, TOKEN);
      const { http } = await openVerify();
      http.script(CONFIRM, reply);
      await confirm();
      expect(screen.getByText(text)).toBeOnTheScreen();
      expect(screen.queryByRole("button", { name: "Confirmar e-mail" })).toBeNull();
      expect(linkTokens.get(VERIFY_EMAIL_PATH)).toBe(kept);
    },
  );

  it("signed in as A, invalid_token: the POST still goes without Authorization", async () => {
    await captureLink(VERIFY_EMAIL_PATH, TOKEN);
    const { http } = await openVerify({ session: DRIVER_SESSION });
    http.script(CONFIRM, { status: 400, body: { code: "invalid_token" } });
    await confirm();
    expect(http.callsTo(CONFIRM)[0]?.init.headers.Authorization).toBeUndefined();
    expect(screen.getByText(LINK_INVALID_MESSAGE)).toBeOnTheScreen();
  });

  it.each<[string, Reply, string]>([
    [
      "503 with Retry-After 2",
      { status: 503, body: { code: "service_unavailable" }, headers: { "Retry-After": "2" } },
      "O serviço está ocupado. Tente de novo em alguns segundos.",
    ],
    [
      "no network",
      "network",
      "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
    ],
  ])(
    "%s: the default text, the link stays, the button back after the wait",
    async (_n, reply, text) => {
      await captureLink(VERIFY_EMAIL_PATH, TOKEN);
      const { http } = await openVerify();
      http.script(CONFIRM, reply);
      await confirm();
      expect(screen.getByRole("alert")).toHaveTextContent(text);
      expect(linkTokens.get(VERIFY_EMAIL_PATH)).toBe(TOKEN);
      await advance(2_000);
      expect(button()).toBeEnabled();
    },
  );
});

describe("VerifyEmailScreen: the way to a new link", () => {
  const PROBLEMS = [
    ["no link", "none"],
    ["a cut link", "cut"],
    ["invalid_token", "invalid"],
  ] as const;

  async function openProblem(
    problem: "none" | "cut" | "invalid",
    options: { session?: AuthResponse; tabs?: boolean } = {},
  ) {
    if (problem !== "none") {
      await captureLink(VERIFY_EMAIL_PATH, problem === "cut" ? TOKEN.slice(1) : TOKEN);
    }
    const t = await openVerify(options);
    if (problem === "invalid") {
      t.http.script(CONFIRM, { status: 400, body: { code: "invalid_token" } });
      await confirm();
    }
    expect(screen.queryByRole("button", { name: "Confirmar e-mail" })).toBeNull();
    return t;
  }

  it.each(PROBLEMS)(
    "a driver not confirmed, %s: opens /account in place of the page, the home below",
    async (_name, problem) => {
      await openProblem(problem, { session: DRIVER_SESSION });
      expect(screen.queryByText(VERIFY_SIGNED_OUT_HINT)).toBeNull();
      await fireEvent.press(screen.getByText(REQUEST_NEW));
      await flush();
      expect(screen).toHavePathname("/account");
      await act(async () => {
        router.back();
      });
      await flush();
      expect(screen).toHavePathname("/");
    },
  );

  it.each<[string, AuthResponse]>([
    ["shipper", SHIPPER_SESSION],
    ["driver already confirmed", VERIFIED_DRIVER_SESSION],
  ])("%s: neither the link nor the hint", async (_name, session) => {
    await openProblem("invalid", { session });
    expect(screen.queryByText(REQUEST_NEW)).toBeNull();
    expect(screen.queryByText(VERIFY_SIGNED_OUT_HINT)).toBeNull();
  });

  it.each(PROBLEMS)("signed out, %s: the hint and no link", async (_name, problem) => {
    await openProblem(problem);
    expect(screen.getByText(VERIFY_SIGNED_OUT_HINT)).toBeOnTheScreen();
    expect(screen.queryByText(REQUEST_NEW)).toBeNull();
  });

  it("signed out, another tab signs in a driver not confirmed: the link shows up, the hint goes", async () => {
    const t = await openProblem("invalid", { tabs: true });
    await fromOutside(async () => t.session.otherTab.write(DRIVER_SESSION));
    expect(screen.getByText(REQUEST_NEW)).toBeOnTheScreen();
    expect(screen.queryByText(VERIFY_SIGNED_OUT_HINT)).toBeNull();
  });
});

describe("VerifyEmailScreen: a new link with the page open", () => {
  async function heldWithNewLink() {
    await captureLink(VERIFY_EMAIL_PATH, TOKEN);
    const t = await openVerify();
    t.http.script(CONFIRM, "hold");
    await confirm();
    const held = t.http.callsTo(CONFIRM)[0];
    if (held === undefined) throw new Error("no confirm request");
    await captureLink(VERIFY_EMAIL_PATH, NEW_TOKEN);
    expect(screen.getByRole("alert")).toHaveTextContent(LINK_TEXTS[VERIFY_EMAIL_PATH].replaced);
    expect(button()).toBeEnabled();
    return { ...t, held };
  }

  it("the old link's late 204: the confirmation, and the new link stays", async () => {
    const { held } = await heldWithNewLink();
    await act(async () => held.answer({ status: 204 }));
    await flush();
    expect(screen.getByText(VERIFIED_TITLE)).toBeOnTheScreen();
    expect(screen.getByText(VERIFIED_MESSAGE)).toBeOnTheScreen();
    expect(linkTokens.get(VERIFY_EMAIL_PATH)).toBe(NEW_TOKEN);
  });

  it("the old link's late 400: the new link's button stays", async () => {
    const { held, http } = await heldWithNewLink();
    await act(async () => held.answer({ status: 400, body: { code: "invalid_token" } }));
    await flush();
    expect(screen.queryByText(LINK_INVALID_MESSAGE)).toBeNull();
    expect(linkTokens.get(VERIFY_EMAIL_PATH)).toBe(NEW_TOKEN);
    http.script(CONFIRM, { status: 204 });
    await confirm();
    expect(JSON.parse(http.callsTo(CONFIRM)[1]?.init.body ?? "")).toEqual({ token: NEW_TOKEN });
  });
});
