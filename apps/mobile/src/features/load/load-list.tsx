import { formatCents } from "@rastreio/shared";
import { Link } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { cardStyle } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { LinkButton } from "@/components/link-button";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { useApiQuery } from "@/hooks/use-api-query";
import { colors, spacing, type } from "@/theme";
import { StatusBadge } from "./status-badge";

export type LoadListFilter = "active" | "all";

const isActive = (status: string) => status !== "closed" && status !== "payment_expired";

/** The shipper's loads, newest first; "active" hides closed and expired-Pix loads. */
export function LoadList({ filter }: { filter: LoadListFilter }) {
  const { data, error, reload } = useApiQuery(loadApi.listLoads);
  const loads =
    data === null
      ? null
      : filter === "active"
        ? data.loads.filter((load) => isActive(load.status))
        : data.loads;
  return (
    <View style={{ gap: spacing.md }}>
      <LinkButton href="/loads/new" label="Nova carga" />
      <FormAlert message={error === null ? null : messageForSignedInAction(error)} />
      {error === null ? null : (
        <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
      )}
      {data === null && error === null ? <Loading /> : null}
      {data !== null && data.loads.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>
          Você ainda não tem cargas. Crie uma, pague por Pix e envie o código ao motorista.
        </Text>
      ) : null}
      {filter === "active" && data !== null && data.loads.length > 0 && loads?.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>Nenhuma carga ativa.</Text>
      ) : null}
      {loads?.map((load) => (
        <Link key={load.id} href={{ pathname: "/loads/[id]", params: { id: load.id } }} asChild>
          <Pressable style={{ ...cardStyle }}>
            <StatusBadge load={load} />
            <Text style={[type.body, { color: colors.label, fontWeight: "600" }]}>
              {load.pickup.address} → {load.dropoff.address}
            </Text>
            <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
              {formatCents(load.priceCents)}
            </Text>
          </Pressable>
        </Link>
      ))}
    </View>
  );
}
