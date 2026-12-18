import type { AuthUser } from "@rastreio/shared";
import { type Href, useFocusEffect } from "expo-router";
import { type ReactNode, useCallback } from "react";
import { Text, View } from "react-native";
import { ContentPage } from "@/components/content-page";
import { LinkRow } from "@/components/link-row";
import { useAuth } from "@/features/auth/auth-context";
import { LogoutButton } from "@/features/auth/logout-button";
import { useWideWeb } from "@/navigation/use-wide-web";
import { colors, spacing, type } from "@/theme";
import { emailVerificationOf } from "./email-verification";
import { EmailVerificationSection } from "./email-verification-section";

/** Header title; on the web, the tab title. */
const TITLE = "Minha conta";

const CREDITS_HREF: Href = "/credits" as string as Href;

/** Exhaustive by the type: a new role breaks the typecheck until it gets a label. */
export const ROLE_LABEL: Record<AuthUser["role"], string> = {
  driver: "Motorista",
  shipper: "Embarcador",
};

/**
 * Minha conta (plan 0017; rules 3, 4.5, 11 and 13): the account's email and role, the driver's email
 * confirmation, the terms and the way to delete the account (plan 0018). Re-reads the account on
 * every focus (an email confirmed in the browser shows up without signing in again); the way back
 * to the foreground is the `AuthProvider`'s. The email is the viewer's own, shown whole, and is never put in a route.
 */
export function AccountScreen() {
  const { state, requestRefresh } = useAuth();
  useFocusEffect(
    useCallback(() => {
      requestRefresh();
    }, [requestRefresh]),
  );
  if (state.status !== "signedIn") {
    return null; // The guard only mounts this signed in.
  }
  return <AccountContent user={state.user} />;
}

function AccountContent({ user }: { user: AuthUser }) {
  const wideWeb = useWideWeb();
  return (
    <ContentPage title={TITLE}>
      <Item label="E-mail">
        <Text selectable style={[type.body, { color: colors.label }]}>
          {user.email}
        </Text>
      </Item>
      <Item label="Tipo de conta">
        <Text style={[type.body, { color: colors.label }]}>{ROLE_LABEL[user.role]}</Text>
      </Item>
      <EmailVerificationStatus user={user} />
      {user.role === "shipper" && !wideWeb ? (
        <LinkRow href={CREDITS_HREF} label="Créditos" />
      ) : null}
      <LinkRow href="/terms" label="Termos de uso e privacidade" />
      {/* Plan 0018: pushed, so "back" returns here. */}
      <LinkRow href="/delete-account" label="Excluir conta" destructive />
      <LogoutButton />
    </ContentPage>
  );
}

function EmailVerificationStatus({ user }: { user: AuthUser }) {
  const verification = emailVerificationOf(user);
  switch (verification) {
    case "notApplicable":
      return null; // the shipper does not withdraw (rules 3 and 4.5)
    case "verified":
      return (
        <Item label="Confirmação do e-mail">
          <Text style={[type.body, { color: colors.label }]}>E-mail confirmado.</Text>
        </Item>
      );
    case "pending":
      return (
        <Item label="Confirmação do e-mail">
          <EmailVerificationSection email={user.email} />
        </Item>
      );
    default: {
      const _exhaustive: never = verification;
      return _exhaustive;
    }
  }
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{label}</Text>
      {children}
    </View>
  );
}
