import type { AuthUser } from "@rastreio/shared";
import { act, render, screen } from "@testing-library/react-native";
import * as SplashScreen from "expo-splash-screen";
import { Text } from "react-native";
import { captureAppState } from "@/test/app-state";
import { AuthProvider, SplashGate, useAuth } from "./auth-context";
import type { AuthState, SessionStore } from "./session-store";

jest.mock("expo-secure-store", () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 42 }));
jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

const USER: AuthUser = {
  id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
  name: null,
  email: "ana@example.com",
  role: "driver",
  emailVerified: false,
  notifyByEmail: true,
};

/** A store whose state the test sets by hand. */
function fakeStore() {
  let state: AuthState = { status: "loading" };
  const listeners = new Set<() => void>();
  const store: SessionStore = {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hydrate: jest.fn(() => Promise.resolve()),
    signIn: jest.fn(() => Promise.resolve({ ok: true as const })),
    logout: jest.fn(() => Promise.resolve({ ok: true as const })),
    endSession: jest.fn(() => Promise.resolve()),
    endDeletedAccount: jest.fn(() => Promise.resolve()),
    replaceUser: jest.fn(() => Promise.resolve()),
    refreshUser: jest.fn(() => Promise.resolve()),
    requestRefresh: jest.fn(),
    getToken: () => null,
    accountScope: () => null,
    api: { request: jest.fn() },
    dispose: () => {},
  };
  const set = (next: AuthState) => {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  };
  return { store, set };
}

function Probe() {
  const { state } = useAuth();
  return <Text>{state.status === "signedIn" ? `in:${state.user.email}` : state.status}</Text>;
}

describe("AuthProvider", () => {
  it("hydrates once and reflects the store changes", async () => {
    const { store, set } = fakeStore();
    await render(
      <AuthProvider store={store}>
        <Probe />
      </AuthProvider>,
    );
    expect(store.hydrate).toHaveBeenCalledTimes(1);
    expect(screen.getByText("loading")).toBeOnTheScreen();

    await act(() => set({ status: "signedIn", user: USER }));
    expect(screen.getByText("in:ana@example.com")).toBeOnTheScreen();

    await act(() => set({ status: "signedOut", notice: "session_expired" }));
    expect(screen.getByText("signedOut")).toBeOnTheScreen();
  });
});

describe("AuthProvider: back to the foreground (plan 0017)", () => {
  it("active → one requestRefresh; background and inactive → none", async () => {
    const appState = captureAppState();
    const { store } = fakeStore();
    await render(
      <AuthProvider store={store}>
        <Probe />
      </AuthProvider>,
    );
    appState.emit("background");
    appState.emit("inactive");
    expect(store.requestRefresh).not.toHaveBeenCalled();
    appState.emit("active");
    expect(store.requestRefresh).toHaveBeenCalledTimes(1);
  });

  it("unmounting the provider removes its subscription once", async () => {
    const appState = captureAppState();
    const { store } = fakeStore();
    const { unmount } = await render(
      <AuthProvider store={store}>
        <Probe />
      </AuthProvider>,
    );
    const [remove, ...others] = appState.removes();
    expect(others).toEqual([]);
    expect(remove).not.toHaveBeenCalled();
    await unmount();
    expect(remove).toHaveBeenCalledTimes(1);
    appState.emit("active");
    expect(store.requestRefresh).not.toHaveBeenCalled();
  });
});

describe("SplashGate", () => {
  beforeEach(() => jest.mocked(SplashScreen.hideAsync).mockClear());

  it("draws nothing while loading and hides the splash once hydrated", async () => {
    const { store, set } = fakeStore();
    await render(
      <AuthProvider store={store}>
        <SplashGate>
          <Text>stack</Text>
        </SplashGate>
      </AuthProvider>,
    );
    expect(screen.queryByText("stack")).toBeNull();
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();

    await act(() => set({ status: "signedOut", notice: null }));
    expect(screen.getByText("stack")).toBeOnTheScreen();
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  });
});
