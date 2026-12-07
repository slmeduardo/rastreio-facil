import { LINK_TOKEN_PATHS, type LinkTokenPath, linkFragment } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { linkTokens } from "@/links/link-token";

// The app's `linkTokens` is a module singleton: a token left by one test would change the next
// one ("no link" becomes the form). Importing this file registers the cleanup.

/** Opens the link of `path` with `token` in the fragment, as the web capture does, inside `act`. */
export async function captureLink(path: LinkTokenPath, token: string): Promise<void> {
  await act(async () => {
    linkTokens.capture({
      location: { pathname: path, hash: linkFragment(token) },
      history: { replaceState: () => {} },
    });
  });
}

export function forgetLinks(): void {
  for (const path of LINK_TOKEN_PATHS) {
    linkTokens.forget(path);
  }
}

afterEach(forgetLinks);
