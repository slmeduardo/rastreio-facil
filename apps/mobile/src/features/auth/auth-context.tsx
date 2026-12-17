import * as SplashScreen from "expo-splash-screen";
import { createContext, type ReactNode, useContext, useEffect, useSyncExternalStore } from "react";
import { type AuthState, type SessionStore, sessionStore } from "./session-store";

const AuthContext = createContext<SessionStore | null>(null);

/** Bridge from the session store to the UI; hydrates it once on mount. */
export function AuthProvider({
  store = sessionStore,
  children,
}: {
  store?: SessionStore;
  children: ReactNode;
}) {
  useEffect(() => {
    void store.hydrate();
  }, [store]);
  return <AuthContext.Provider value={store}>{children}</AuthContext.Provider>;
}

export type Auth = {
  state: AuthState;
  signIn: SessionStore["signIn"];
  logout: SessionStore["logout"];
  refreshUser: SessionStore["refreshUser"];
  api: SessionStore["api"];
};

export function useAuth(): Auth {
  const store = useContext(AuthContext);
  if (store === null) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return {
    state,
    signIn: store.signIn,
    logout: store.logout,
    refreshUser: store.refreshUser,
    api: store.api,
  };
}

/**
 * Draws nothing until the stored session is read, so the login never flashes before the home
 * screen; then hides the native splash (kept by `preventAutoHideAsync` in the root layout).
 */
export function SplashGate({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const loading = state.status === "loading";
  useEffect(() => {
    if (!loading) {
      void SplashScreen.hideAsync();
    }
  }, [loading]);
  return loading ? null : children;
}
