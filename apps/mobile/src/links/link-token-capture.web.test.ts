import { RESET_PASSWORD_PATH } from "@rastreio/shared";
import type { LinkTokenStore } from "./link-token";

// Project `web` (jsdom): importing the module runs the capture of the app on the real page.

/** Same shape as the API tokens: 32 random bytes in base64url (43 characters). */
const TOKEN = `${"a".repeat(21)}-_${"Z".repeat(20)}`;

it("captures the link token when the module is imported", () => {
  window.history.pushState(null, "", `${RESET_PASSWORD_PATH}#token=${TOKEN}`);
  let linkTokens: LinkTokenStore | undefined;

  jest.isolateModules(() => {
    // Resolves link-token-capture.web.ts in this project, like Metro does for the web bundle.
    jest.requireActual("./link-token-capture");
    linkTokens = jest.requireActual<typeof import("./link-token")>("./link-token").linkTokens;
  });

  expect(window.location.href).toBe(`${window.location.origin}${RESET_PASSWORD_PATH}`);
  expect(linkTokens?.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
});
