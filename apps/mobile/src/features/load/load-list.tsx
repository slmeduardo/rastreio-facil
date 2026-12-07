import { formatCents } from "@rastreio/shared";
import { Link } from "expo-router";
import { Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { useApiQuery } from "@/hooks/use-api-query";
import { colors, spacing, type } from "@/theme";
import { loadStatusLabel } from "./load-status";

/** The shipper's loads on the home, newest first. */
export function LoadList() {
  const { data, error, reload } = useApiQuery(loadApi.listLoads);
  return (
    <View style={{ gap: spacing.md }}>
      <Link href="/loads/new" style={[type.body, { color: colors.tint, fontWeight: "600" }]}>
        <Text>Nova carga</Text>
      </Link>
      <FormAlert message={error === null ? null : messageForSignedInAction(error)} />
      {error === null ? null : (
        <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
      )}
      {data?.loads.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>
          Você ainda não tem cargas.
        </Text>
      ) : null}
      {data?.loads.map((load) => (
        <Link
          key={load.id}
          href={{ pathname: "/loads/[id]", params: { id: load.id } }}
          style={[type.body, { color: colors.tint }]}
        >
          <Text>
            {load.pickup.address} → {load.dropoff.address} · {formatCents(load.priceCents)} ·{" "}
            {loadStatusLabel(load)}
          </Text>
        </Link>
      ))}
    </View>
  );
}
