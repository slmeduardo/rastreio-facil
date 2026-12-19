import { fetch as expoFetch } from "expo/fetch";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import * as adminApi from "@/api/admin-api";
import { type ApiClient, createApiClient } from "@/api/client";
import { deviceHeaders } from "@/api/device-headers";
import { API_BASE_URL } from "@/config/api-url";
import type { AdminSession } from "./admin-session-format";
import { clearAdminSession, readAdminSession, writeAdminSession } from "./admin-session-storage";

export type AdminAuth = {
  /** `null` on the login screen and after a logout or a 401. */
  session: AdminSession | null;
  api: ApiClient;
  signIn(session: AdminSession): void;
  signOut(): void;
};

const AdminContext = createContext<AdminAuth | null>(null);

/**
 * Owns the support panel session (part 12): separate from the app's AuthProvider, kept in the
 * tab's browser storage, sent in x-admin-session. A 401 clears it; the guard goes to /admin/login.
 */
export function AdminSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AdminSession | null>(() => readAdminSession());

  const expire = useCallback((sentToken: string) => {
    setSession((current) => (current?.token === sentToken ? null : current));
    clearAdminSession(sentToken);
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE_URL,
        fetch: expoFetch,
        getToken: () => null,
        getDeviceHeaders: deviceHeaders,
        onSessionExpired: () => {},
        onAdminSessionExpired: expire,
      }),
    [expire],
  );

  const signIn = useCallback((next: AdminSession) => {
    writeAdminSession(next);
    setSession(next);
  }, []);

  const signOut = useCallback(() => {
    clearAdminSession();
    setSession(null);
    if (session !== null) {
      void adminApi.logout(api, session.token);
    }
  }, [api, session]);

  const value = useMemo<AdminAuth>(
    () => ({ session, api, signIn, signOut }),
    [session, api, signIn, signOut],
  );
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdmin(): AdminAuth {
  const value = useContext(AdminContext);
  if (value === null) {
    throw new Error("useAdmin must be used inside AdminSessionProvider");
  }
  return value;
}
