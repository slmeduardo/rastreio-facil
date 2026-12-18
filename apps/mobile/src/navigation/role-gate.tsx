import type { UserRole } from "@rastreio/shared";
import { Redirect } from "expo-router";
import type { ReactNode } from "react";
import { useAuth } from "@/features/auth/auth-context";

/** Keeps a tab route of the other role unreachable: opened directly, it goes to Início. */
export function RoleGate({
  accountRole,
  children,
}: {
  accountRole: UserRole;
  children: ReactNode;
}) {
  const { state } = useAuth();
  if (state.status !== "signedIn") {
    return null; // The guard only mounts the signed-in area.
  }
  if (state.user.role !== accountRole) {
    return <Redirect href="/" />;
  }
  return <>{children}</>;
}
