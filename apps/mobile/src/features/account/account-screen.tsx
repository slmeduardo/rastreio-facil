import type { AccountExport, AuthUser } from "@rastreio/shared";
import { type Href, Link, useFocusEffect } from "expo-router";
import { type ReactNode, useCallback, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import * as authApi from "@/api/auth-api";
import {
  ACCOUNT_EXPORT_LIMIT_MESSAGE,
  messageForSignedInAction,
  SIGNED_IN_ACTION_FAILED,
} from "@/api/error-messages";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { LinkRow } from "@/components/link-row";
import { spaceKeyHandler } from "@/components/space-key";
import { Chip } from "@/components/ui/chip";
import { useAuth } from "@/features/auth/auth-context";
import { LogoutButton } from "@/features/auth/logout-button";
import { useSubmit } from "@/hooks/use-submit";
import { useWideWeb } from "@/navigation/use-wide-web";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";
import { emailVerificationOf } from "./email-verification";
import { EmailVerificationSection } from "./email-verification-section";
import { saveAccountExport } from "./export-data";

/** Header title; on the web, the tab title. */
const TITLE = "Minha conta";

const CREDITS_HREF: Href = "/credits" as string as Href;

/** Exhaustive by the type: a new role breaks the typecheck until it gets a label. */
export const ROLE_LABEL: Record<AuthUser["role"], string> = {
  driver: "Motorista",
  shipper: "Embarcador",
};

/**
 * Minha conta (plan 0017; rules 3, 4.5, 11 and 13; AC-03.2 and AC-03.3): the account's name,
 * email and role, the driver's email confirmation, the terms and the way to delete the account
 * (plan 0018). Re-reads the account on every focus (an email confirmed in the browser shows up
 * without signing in again); the way back to the foreground is the `AuthProvider`'s. The email is
 * the viewer's own, shown whole, and is never put in a route.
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
      <NameRow name={user.name} />
      <Item label="E-mail">
        <Text selectable style={[type.body, { color: colors.label }]}>
          {user.email}
        </Text>
      </Item>
      <Item label="Tipo de conta">
        <Text style={[type.body, { color: colors.label }]}>{ROLE_LABEL[user.role]}</Text>
      </Item>
      <EmailVerificationStatus user={user} />
      <EmailNotificationsRow user={user} />
      {user.role === "shipper" && !wideWeb ? (
        <LinkRow href={CREDITS_HREF} label="Créditos" />
      ) : null}
      <LinkRow href="/terms" label="Termos de uso e privacidade" />
      <ExportDataAction />
      {/* Plan 0018: pushed, so "back" returns here. */}
      <LinkRow href="/delete-account" label="Excluir conta" destructive />
      <LogoutButton />
    </ContentPage>
  );
}

function NameRow({ name }: { name: string | null }) {
  const shownName = name !== null && name.length > 0 ? name : null;
  const label = shownName === null ? "Nome. Adicionar nome" : `Nome, ${shownName}. Alterar nome`;
  return (
    <Link href="/edit-name" asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={label}
        style={{
          ...continuousCorners,
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: spacing.sm,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.separator,
          backgroundColor: colors.surface,
        }}
      >
        <View style={{ flex: 1, gap: spacing.xs }}>
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Nome</Text>
          <Text style={[type.body, { color: shownName === null ? colors.tint : colors.label }]}>
            {shownName ?? "Adicionar nome"}
          </Text>
        </View>
        <Text aria-hidden style={[type.body, { color: colors.secondaryLabel }]}>
          ›
        </Text>
      </Pressable>
    </Link>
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
          <Chip label="Confirmado" tone="ok" />
        </Item>
      );
    case "pending":
      return (
        <Item label="Confirmação do e-mail">
          <Chip label="Pendente" tone="pending" />
          <EmailVerificationSection email={user.email} />
        </Item>
      );
    default: {
      const _exhaustive: never = verification;
      return _exhaustive;
    }
  }
}

const NOTIFICATIONS_LABEL = "Avisos por e-mail";
export const NOTIFICATIONS_CAPTION =
  "Motorista vinculado, rastreio, chegada e prêmio. Os e-mails de segurança chegam sempre.";

/**
 * "Avisos por e-mail" (part 08; AC-08.5): a switch row for both roles. Tapping flips it right away
 * (optimistic); the PATCH result replaces the session user, and a failure puts the switch back and
 * shows the signed-in action text. The caption states that security emails are always sent.
 */
function EmailNotificationsRow({ user }: { user: AuthUser }) {
  const { api, accountScope, replaceUser } = useAuth();
  // The value shown while a PATCH is in flight (optimistic); null falls back to the session user.
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const enabled = optimistic ?? user.notifyByEmail;
  const busy = optimistic !== null;

  function abortRequest(scopeUserId: string, scopeSignal: AbortSignal): void {
    if (scopeSignal.aborted && accountScope()?.userId === scopeUserId) {
      setOptimistic(null);
      setFailure(SIGNED_IN_ACTION_FAILED);
    }
  }

  async function toggle(): Promise<void> {
    if (busy) {
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    setOptimistic(!enabled);
    setFailure(null);
    const result = await authApi.updateNotifications(api, scope, { notifyByEmail: !enabled });
    if (scope.signal.aborted) {
      abortRequest(scope.userId, scope.signal);
      return;
    }
    if (result.ok) {
      await replaceUser(result.data);
      if (scope.signal.aborted) {
        abortRequest(scope.userId, scope.signal);
        return;
      }
      setOptimistic(null);
      return;
    }
    setOptimistic(null);
    setFailure(messageForSignedInAction(result.error));
  }

  return (
    <View style={{ gap: spacing.xs }}>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={NOTIFICATIONS_LABEL}
        accessibilityState={{ checked: enabled, disabled: busy }}
        aria-checked={enabled}
        disabled={busy}
        onPress={() => void toggle()}
        onKeyDown={spaceKeyHandler(() => void toggle(), busy)}
        style={({ pressed }) => ({
          ...continuousCorners,
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: spacing.sm,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.separator,
          backgroundColor: colors.surface,
          opacity: busy ? 0.6 : pressed ? 0.82 : 1,
        })}
      >
        <View style={{ flex: 1, gap: spacing.xxs }}>
          <Text style={[type.body, { color: colors.label }]}>{NOTIFICATIONS_LABEL}</Text>
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
            {NOTIFICATIONS_CAPTION}
          </Text>
        </View>
        <View
          style={{
            width: 44,
            height: 26,
            borderRadius: 13,
            padding: 3,
            justifyContent: "center",
            alignItems: enabled ? "flex-end" : "flex-start",
            backgroundColor: enabled ? colors.tint : colors.separator,
          }}
        >
          <View
            style={{
              width: 20,
              height: 20,
              borderRadius: 10,
              backgroundColor: colors.surface,
            }}
          />
        </View>
      </Pressable>
      <FormAlert message={failure} />
    </View>
  );
}

const EXPORT_LABEL = "Baixar meus dados";
const EXPORT_BUSY_LABEL = "Baixando…";
/** Said under the action for both roles (plan 0010, "Onde fica o botão"). */
export const EXPORT_CAPTION = "Um arquivo com tudo o que guardamos sobre você.";

/**
 * "Baixar meus dados" (plan 0010, rule 13; AC-10.5): the same row look as the other account
 * actions, with the caption below the label. The export is the account's own, in the account
 * scope like the other authenticated actions; the 429 keeps the button off while `useSubmit`
 * waits the `Retry-After`, and the next tap saves the file the platform chose (share sheet on
 * the phone, download on the web).
 */
function ExportDataAction() {
  const { api, accountScope } = useAuth();
  const submit = useSubmit<AccountExport>();

  async function download(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await submit.submit(() => authApi.exportAccount(api, scope));
    if (result?.ok) {
      await saveAccountExport(result.data);
    }
  }

  const busy = submit.busy;
  const off = busy || submit.coolingDown;
  const failure =
    submit.error === null
      ? null
      : messageForSignedInAction(submit.error, {
          too_many_attempts: ACCOUNT_EXPORT_LIMIT_MESSAGE,
        });

  return (
    <View style={{ gap: spacing.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={busy ? EXPORT_BUSY_LABEL : EXPORT_LABEL}
        aria-busy={busy}
        disabled={off}
        onPress={() => void download()}
        style={({ pressed }) => ({
          ...continuousCorners,
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: spacing.sm,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.separator,
          backgroundColor: colors.surface,
          opacity: off ? 0.45 : pressed ? 0.82 : 1,
        })}
      >
        <View style={{ flex: 1, gap: spacing.xxs }}>
          <Text style={[type.body, { color: colors.label }]}>
            {busy ? EXPORT_BUSY_LABEL : EXPORT_LABEL}
          </Text>
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{EXPORT_CAPTION}</Text>
        </View>
        {busy ? <ActivityIndicator color={colors.secondaryLabel} /> : null}
      </Pressable>
      <FormAlert message={failure} />
    </View>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{label}</Text>
      {children}
    </View>
  );
}
