import type { AdminFraudFlag } from "@rastreio/shared";
import { useRouter } from "expo-router";
import { Text } from "react-native";
import { Card } from "@/components/card";
import { ListRow } from "@/components/ui/list-row";
import { colors, type } from "@/theme";
import { formatDateTime, fraudFlagTitle } from "./admin-format";

function flagDetail(flag: AdminFraudFlag): string {
  const emails =
    flag.involvedEmails.length > 0
      ? flag.involvedEmails
      : [flag.userEmail, flag.otherUserEmail].filter((email): email is string => email !== null);
  return `${formatDateTime(flag.createdAt)} · ${emails.length > 0 ? emails.join(" · ") : "—"}`;
}

/** Fraud alerts as a compact list; a flag with a load links to that load's panel page. */
export function FraudFlagsList({
  flags,
  emptyText = "Nenhum alerta de fraude.",
}: {
  flags: readonly AdminFraudFlag[];
  emptyText?: string;
}) {
  const router = useRouter();
  if (flags.length === 0) {
    return <Text style={[type.body, { color: colors.secondaryLabel }]}>{emptyText}</Text>;
  }
  return (
    <Card padded={false}>
      {flags.map((flag, index) => {
        const loadId = flag.loadId;
        return (
          <ListRow
            key={flag.id}
            title={fraudFlagTitle(flag)}
            detail={flagDetail(flag)}
            action={loadId === null ? undefined : "Ver carga"}
            divided={index > 0}
            onPress={
              loadId === null
                ? undefined
                : () => router.push({ pathname: "/admin/loads/[id]", params: { id: loadId } })
            }
          />
        );
      })}
    </Card>
  );
}
