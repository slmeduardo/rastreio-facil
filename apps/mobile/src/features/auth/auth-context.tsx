import * as SplashScreen from "expo-splash-screen";
import { createContext, type ReactNode, useContext, useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { clearPendingLoginNext } from "./login-next-pending";
import { type AuthState, type SessionStore, sessionStore } from "./session-store";

const AuthContext = createContext<SessionStore | null>(null);

/**
 * Bridge from the session store to the UI; hydrates it once on mount. Re-reads the account whenever
 * the app comes back to the foreground (plan 0017: an email confirmed in the browser shows up in any
 * screen; on the web, `react-native-web` maps this to `visibilitychange`). Here and not in the
 * store: the background tasks use the store without the tree and need no such trigger.
 */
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
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        store.requestRefresh();
      }
    });
    return () => subscription.remove();
  }, [store]);
  return <AuthContext.Provider value={store}>{children}</AuthContext.Provider>;
}

export type Auth = {
  state: AuthState;
  signIn: SessionStore["signIn"];
  logout: SessionStore["logout"];
  /** Only the delete account screen (plan 0018). */
  endDeletedAccount: SessionStore["endDeletedAccount"];
  /** Only the edit name screen (AC-03.3). */
  replaceUser: SessionStore["replaceUser"];
  refreshUser: SessionStore["refreshUser"];
  requestRefresh: SessionStore["requestRefresh"];
  accountScope: SessionStore["accountScope"];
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
    logout: () => {
      clearPendingLoginNext();
      return store.logout();
    },
    endDeletedAccount: store.endDeletedAccount,
    replaceUser: store.replaceUser,
    refreshUser: store.refreshUser,
    requestRefresh: store.requestRefresh,
    accountScope: store.accountScope,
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
