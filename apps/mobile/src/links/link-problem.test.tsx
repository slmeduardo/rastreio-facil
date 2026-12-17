import { type LinkTokenPath, RESET_PASSWORD_PATH, VERIFY_EMAIL_PATH } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { type Href, router, Stack } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import { Text } from "react-native";
import { createTestStore, flush, renderWithAuth } from "@/test/render-with-auth";
import {
  LINK_INVALID_MESSAGE,
  LINK_MALFORMED_MESSAGE,
  LINK_TOO_MANY_ATTEMPTS,
  noLinkMessage,
} from "./link-messages";
import { type LinkNext, LinkProblem } from "./link-problem";
import type { LinkProblemView } from "./link-view";

const EXIT = "Ir para o início";
const REQUEST_NEW = "Pedir um novo link";
const HINT = "Para pedir outro link, faça outra coisa.";

type Props = Parameters<typeof LinkProblem>[0];

/** A test-only route, so it is not among the typed routes of src/app. */
const TEST_TARGET = "/target" as Href;

const INVALID: LinkProblemView = { kind: "invalid", message: null };

/** A test-only root route (outside both groups, like the link screens) drawing the problem. */
async function show(props: Partial<Props> = {}) {
  const all: Props = {
    problem: INVALID,
    path: RESET_PASSWORD_PATH,
    platform: "web",
    next: null,
    ...props,
  };
  const t = createTestStore();
  await renderWithAuth(t.store, {
    initialUrl: "/probe",
    routes: { probe: () => <LinkProblem {...all} /> },
  });
  return t;
}

describe("LinkProblem", () => {
  it.each<[LinkProblemView["kind"], LinkTokenPath, string, string]>([
    ["noLink", RESET_PASSWORD_PATH, "web", noLinkMessage("web", RESET_PASSWORD_PATH)],
    ["noLink", RESET_PASSWORD_PATH, "ios", noLinkMessage("ios", RESET_PASSWORD_PATH)],
    ["noLink", VERIFY_EMAIL_PATH, "web", noLinkMessage("web", VERIFY_EMAIL_PATH)],
    ["noLink", VERIFY_EMAIL_PATH, "ios", "Abra o link do e-mail no navegador do celular."],
    ["incomplete", RESET_PASSWORD_PATH, "web", LINK_MALFORMED_MESSAGE],
    ["incomplete", VERIFY_EMAIL_PATH, "ios", LINK_MALFORMED_MESSAGE],
    ["invalid", RESET_PASSWORD_PATH, "web", LINK_INVALID_MESSAGE],
    ["invalid", VERIFY_EMAIL_PATH, "ios", LINK_INVALID_MESSAGE],
  ])("%s of %s on %s: its text, the exit and no request", async (kind, path, platform, text) => {
    const problem: LinkProblemView = kind === "invalid" ? INVALID : { kind };
    const { http } = await show({ problem, path, platform });
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(screen.getByText(EXIT)).toBeOnTheScreen();
    expect(http.calls).toHaveLength(0);
  });

  it("the message of invalid replaces its text", async () => {
    await show({ problem: { kind: "invalid", message: LINK_TOO_MANY_ATTEMPTS } });
    expect(screen.getByText(LINK_TOO_MANY_ATTEMPTS)).toBeOnTheScreen();
    expect(screen.queryByText(LINK_INVALID_MESSAGE)).toBeNull();
  });

  it("the exit leads to the start (the login, signed out) and sends nothing", async () => {
    const { http } = await show({ problem: { kind: "noLink" } });
    await fireEvent.press(screen.getByText(EXIT));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(http.calls).toHaveLength(0);
  });

  it.each<LinkProblemView>([{ kind: "noLink" }, { kind: "incomplete" }, INVALID])(
    "next request on %p: Pedir um novo link replaces the route",
    async (problem) => {
      const { http } = await show({ problem, next: { kind: "request", href: "/terms" } });
      expect(screen.getByText(EXIT)).toBeOnTheScreen();
      expect(screen.queryByText(HINT)).toBeNull();
      const couldGoBack = router.canGoBack();
      await fireEvent.press(screen.getByText(REQUEST_NEW));
      await flush();
      expect(screen).toHavePathname("/terms");
      // With a push there would be something to go back to.
      expect(router.canGoBack()).toBe(couldGoBack);
      expect(http.calls).toHaveLength(0);
    },
  );

  it.each<[string, LinkNext, boolean]>([
    ["hint", { kind: "hint", text: HINT }, true],
    ["null", null, false],
  ])("next %s: no Pedir um novo link, the exit stays", async (_name, next, hint) => {
    await show({ next });
    expect(screen.queryByText(REQUEST_NEW)).toBeNull();
    expect(screen.queryByText(HINT) !== null).toBe(hint);
    expect(screen.getByText(EXIT)).toBeOnTheScreen();
  });

  // Plan 0016, Auditoria (Manutenibilidade): the target's group has an anchor, which `withAnchor`
  // puts below the target.
  it("next request into a group with an anchor: the anchor goes below the target", async () => {
    const { store } = createTestStore();
    await renderWithAuth(store, {
      initialUrl: "/probe",
      routes: {
        probe: () => (
          <LinkProblem
            problem={INVALID}
            path={RESET_PASSWORD_PATH}
            platform="web"
            next={{ kind: "request", href: TEST_TARGET }}
          />
        ),
        "(probe)/_layout": { default: () => <Stack />, unstable_settings: { anchor: "start" } },
        "(probe)/start": () => <Text>Start</Text>,
        "(probe)/target": () => <Text>Target</Text>,
      },
    });
    await fireEvent.press(screen.getByText(REQUEST_NEW));
    await flush();
    expect(screen).toHavePathname("/target");
    expect(router.canGoBack()).toBe(true);
    await act(async () => {
      router.back();
    });
    await flush();
    expect(screen).toHavePathname("/start");
  });
});
