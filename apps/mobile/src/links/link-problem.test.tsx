import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import { createTestStore, flush, renderWithAuth } from "@/test/render-with-auth";
import {
  LINK_INVALID_MESSAGE,
  LINK_MALFORMED_MESSAGE,
  LINK_TOO_MANY_ATTEMPTS,
  noLinkMessage,
} from "./link-messages";
import { LinkProblem } from "./link-problem";

const EXIT = "Ir para o início";
const REQUEST_NEW = "Pedir um novo link";

/** A test-only root route (outside both groups, like the link screens) drawing the problem. */
async function show(props: Parameters<typeof LinkProblem>[0]) {
  const t = createTestStore();
  await renderWithAuth(t.store, {
    initialUrl: "/probe",
    routes: { probe: () => <LinkProblem {...props} /> },
  });
  return t;
}

describe("LinkProblem", () => {
  it.each([
    ["none", "web", noLinkMessage("web")],
    ["none", "ios", noLinkMessage("ios")],
    ["malformed", "web", LINK_MALFORMED_MESSAGE],
    ["malformed", "ios", LINK_MALFORMED_MESSAGE],
    ["invalid", "web", LINK_INVALID_MESSAGE],
    ["invalid", "ios", LINK_INVALID_MESSAGE],
  ] as const)("%s on %s: its text, the exit and no request", async (kind, platform, text) => {
    const { http } = await show({ kind, platform });
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(screen.getByText(EXIT)).toBeOnTheScreen();
    expect(http.calls).toHaveLength(0);
  });

  it("message replaces the text of the kind", async () => {
    await show({ kind: "invalid", platform: "web", message: LINK_TOO_MANY_ATTEMPTS });
    expect(screen.getByText(LINK_TOO_MANY_ATTEMPTS)).toBeOnTheScreen();
    expect(screen.queryByText(LINK_INVALID_MESSAGE)).toBeNull();
  });

  it("the exit leads to the start (the login, signed out) and sends nothing", async () => {
    const { http } = await show({ kind: "none", platform: "web" });
    await fireEvent.press(screen.getByText(EXIT));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(http.calls).toHaveLength(0);
  });

  it.each(["none", "malformed", "invalid"] as const)(
    "%s with requestHref and canRequestNew: Pedir um novo link replaces the route",
    async (kind) => {
      const { http } = await show({
        kind,
        platform: "web",
        requestHref: "/terms",
        canRequestNew: true,
      });
      expect(screen.getByText(EXIT)).toBeOnTheScreen();
      const couldGoBack = router.canGoBack();
      await fireEvent.press(screen.getByText(REQUEST_NEW));
      await flush();
      expect(screen).toHavePathname("/terms");
      // With a push there would be something to go back to.
      expect(router.canGoBack()).toBe(couldGoBack);
      expect(http.calls).toHaveLength(0);
    },
  );

  it.each([
    ["without canRequestNew", { requestHref: "/terms" }],
    ["with canRequestNew false", { requestHref: "/terms", canRequestNew: false }],
    ["without requestHref", { canRequestNew: true }],
  ] as const)("%s: no Pedir um novo link, the exit stays", async (_name, props) => {
    await show({ kind: "invalid", platform: "web", ...props });
    expect(screen.queryByText(REQUEST_NEW)).toBeNull();
    expect(screen.getByText(EXIT)).toBeOnTheScreen();
  });
});
