import {
  type AdminUserSearchResponse,
  type AdminUserSummary,
  adminUserSearchRequestSchema,
  formatCents,
} from "@rastreio/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import * as adminApi from "@/api/admin-api";
import type { ApiClient } from "@/api/client";
import { messageForError } from "@/api/error-messages";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { LinkButton } from "@/components/link-button";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { Chip } from "@/components/ui/chip";
import { FilterChips } from "@/components/ui/filter-chips";
import { ListRow } from "@/components/ui/list-row";
import { useSubmit } from "@/hooks/use-submit";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";
import { formatDateTime, USER_ROLE_LABEL } from "./admin-format";
import { useAdmin } from "./admin-session";
import { AdminSectionHeading, AdminShell } from "./admin-shell";
import { FraudFlagsList } from "./fraud-flags-list";
import { type AdminQuery, useAdminQuery } from "./use-admin-query";

type PanelTab = "fraud" | "cash" | "actions";

const TABS: Record<PanelTab, string> = {
  fraud: "Alertas de fraude",
  cash: "Conferências de caixa",
  actions: "Registro de ações",
};

const requestFraudFlags = (api: ApiClient, token: string) => adminApi.fraudFlags(api, token);
const requestCash = (api: ApiClient, token: string) => adminApi.cashReconciliations(api, token);
const requestActions = (api: ApiClient, token: string) => adminApi.actions(api, token);

/** `/admin`: account search plus fraud alerts, cash reconciliations and (superadmin) actions. */
export function AdminHomeScreen() {
  return (
    <AdminShell>
      <AdminHomeContent />
    </AdminShell>
  );
}

function AdminHomeContent() {
  const { session } = useAdmin();
  const [tab, setTab] = useState<PanelTab>("fraud");
  if (session === null) {
    return null;
  }
  const options: PanelTab[] =
    session.admin.role === "superadmin" ? ["fraud", "cash", "actions"] : ["fraud", "cash"];
  return (
    <>
      <AccountSearch />
      {session.admin.role === "superadmin" ? (
        <LinkButton href="/admin/money-requests" label="Pedidos de dinheiro" variant="secondary" />
      ) : null}
      <FilterChips
        label="Seções do painel"
        options={options.map((id) => ({ id, label: TABS[id] }))}
        value={tab}
        onChange={(id) => setTab(id as PanelTab)}
      />
      {tab === "fraud" ? <FraudSection /> : null}
      {tab === "cash" ? <CashSection /> : null}
      {tab === "actions" ? <ActionsSection /> : null}
    </>
  );
}

function AccountSearch() {
  const { api, session } = useAdmin();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [results, setResults] = useState<AdminUserSummary[] | null>(null);
  const submit = useSubmit<AdminUserSearchResponse>();

  async function search(): Promise<void> {
    if (session === null) {
      return;
    }
    const parsed = adminUserSearchRequestSchema.safeParse({ query });
    if (!parsed.success) {
      setFieldError(
        query.trim().length < 3
          ? "Digite pelo menos 3 caracteres."
          : "Busque por e-mail completo ou id da conta.",
      );
      return;
    }
    const result = await submit.submit(() =>
      adminApi.searchUsers(api, session.token, parsed.data.query),
    );
    if (result?.ok) {
      setResults(result.data.users);
    }
  }

  return (
    <View style={{ gap: spacing.md }}>
      <Text
        accessibilityRole="header"
        aria-level={2}
        style={[type.headline, { color: colors.label }]}
      >
        Buscar conta
      </Text>
      <TextField
        label="Buscar conta"
        description="E-mail completo ou id da conta."
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          setFieldError(undefined);
        }}
        error={fieldError}
        disabled={submit.busy}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={() => void search()}
      />
      <SubmitButton
        label="Buscar"
        busyLabel="Buscando…"
        busy={submit.busy}
        disabled={submit.coolingDown}
        onPress={() => void search()}
      />
      <FormAlert message={submit.error === null ? null : messageForError(submit.error)} />
      {results === null ? null : results.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>Nenhuma conta encontrada.</Text>
      ) : (
        <Card padded={false}>
          {results.map((user, index) => (
            <Pressable
              key={user.id}
              accessibilityRole="button"
              onPress={() =>
                router.push({ pathname: "/admin/users/[id]", params: { id: user.id } })
              }
              style={({ pressed }) => ({
                ...continuousCorners,
                minHeight: 64,
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
                paddingVertical: spacing.sm,
                paddingHorizontal: spacing.md,
                borderTopWidth: index > 0 ? 1 : 0,
                borderTopColor: colors.separator,
                borderRadius: radius.lg,
                backgroundColor: pressed ? colors.background : colors.surface,
              })}
            >
              <View style={{ flex: 1, gap: spacing.xxs }}>
                <Text style={[type.callout, { color: colors.label, fontWeight: "700" }]}>
                  {user.email}
                </Text>
                <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
                  {`${USER_ROLE_LABEL[user.role]} · ${user.name ?? "Sem nome"}`}
                </Text>
                {user.bannedAt !== null || user.deletedAt !== null ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
                    {user.bannedAt !== null ? <Chip label="Bloqueada" tone="pending" /> : null}
                    {user.deletedAt !== null ? <Chip label="Excluída" tone="pending" /> : null}
                  </View>
                ) : null}
              </View>
              <Text aria-hidden style={[type.body, { color: colors.secondaryLabel }]}>
                ›
              </Text>
            </Pressable>
          ))}
        </Card>
      )}
    </View>
  );
}

function QueryFailure({
  error,
  reload,
}: {
  error: NonNullable<AdminQuery<unknown>["error"]>;
  reload(): void;
}) {
  return (
    <View style={{ gap: spacing.sm }}>
      <FormAlert message={messageForError(error)} />
      <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
    </View>
  );
}

function FraudSection() {
  const { data, error, reload } = useAdminQuery(requestFraudFlags);
  return (
    <View style={{ gap: spacing.md }}>
      <AdminSectionHeading title="Alertas de fraude" />
      {data === null && error === null ? <Loading /> : null}
      {error !== null ? <QueryFailure error={error} reload={reload} /> : null}
      {data === null ? null : <FraudFlagsList flags={data.flags} />}
    </View>
  );
}

function CashSection() {
  const { data, error, reload } = useAdminQuery(requestCash);
  return (
    <View style={{ gap: spacing.md }}>
      <AdminSectionHeading title="Conferências de caixa" />
      {data === null && error === null ? <Loading /> : null}
      {error !== null ? <QueryFailure error={error} reload={reload} /> : null}
      {data === null ? null : data.reconciliations.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>
          Nenhuma conferência de caixa.
        </Text>
      ) : (
        <Card padded={false}>
          {data.reconciliations.map((item, index) => (
            <ListRow
              key={item.id}
              title={item.ok ? "Ok" : "Falta"}
              detail={formatDateTime(item.ranAt)}
              figure={formatCents(item.shortfallCents)}
              figureNote={item.ok ? "sem falta" : "falta"}
              quiet={item.ok}
              divided={index > 0}
            />
          ))}
        </Card>
      )}
    </View>
  );
}

function ActionsSection() {
  const { data, error, reload } = useAdminQuery(requestActions);
  return (
    <View style={{ gap: spacing.md }}>
      <AdminSectionHeading title="Registro de ações" />
      {data === null && error === null ? <Loading /> : null}
      {error !== null ? <QueryFailure error={error} reload={reload} /> : null}
      {data === null ? null : data.actions.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>Nenhuma ação registrada.</Text>
      ) : (
        <Card padded={false}>
          {data.actions.map((action, index) => {
            const target =
              action.targetType === null
                ? "—"
                : `${action.targetType}${action.targetId === null ? "" : ` ${action.targetId}`}`;
            return (
              <ListRow
                key={action.id}
                title={action.action}
                detail={`${formatDateTime(action.at)} · ${target} · ${action.ip}${
                  action.reason === null ? "" : ` · ${action.reason}`
                }`}
                divided={index > 0}
              />
            );
          })}
        </Card>
      )}
    </View>
  );
}
