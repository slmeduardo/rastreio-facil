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

/** The shipper's loads on the home, newest first. */
export function LoadList() {
  const { data, error, reload } = useApiQuery(loadApi.listLoads);
  return (
    <View style={{ gap: spacing.md }}>
      <LinkButton href="/loads/new" label="Nova carga" />
      <FormAlert message={error === null ? null : messageForSignedInAction(error)} />
      {error === null ? null : (
        <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
      )}
      {data === null && error === null ? <Loading /> : null}
      {data?.loads.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>
          Você ainda não tem cargas. Crie uma, pague por Pix e envie o código ao motorista.
        </Text>
      ) : null}
      {data?.loads.map((load) => (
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
