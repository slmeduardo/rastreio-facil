import { formatCents } from "@rastreio/shared";
import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import { getCredits } from "@/api/credits-api";
import { messageForSignedInAction } from "@/api/error-messages";
import { Card } from "@/components/card";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { ListRow } from "@/components/ui/list-row";
import { Totem } from "@/components/ui/totem";
import { useApiQuery } from "@/hooks/use-api-query";
import { colors, spacing, type } from "@/theme";
import { creditEntryView } from "./credit-entry";

const TITLE = "Créditos";

/** Créditos: the shipper's balance and movements (spec 04, AC-04.14). */
export function CreditsScreen() {
  const router = useRouter();
  const { data, error, reload } = useApiQuery(getCredits);

  return (
    <ContentPage title={TITLE}>
      {data === null && error === null ? <Loading /> : null}
      {data === null ? null : (
        <>
          <Totem
            placement="standalone"
            large
            title="Saldo de crédito"
            items={[{ value: formatCents(data.balanceCents), label: "para a próxima carga" }]}
            footnote="O crédito abate o valor da próxima carga e não pode ser sacado."
          />
          <View style={{ gap: spacing.sm }}>
            <Text
              accessibilityRole="header"
              aria-level={2}
              style={[type.headline, { color: colors.label }]}
            >
              Movimentos
            </Text>
            {data.entries.length === 0 ? (
              <Text style={[type.body, { color: colors.secondaryLabel }]}>
                Nenhum movimento ainda. Uma carga cancelada ou com código vencido vira crédito aqui.
              </Text>
            ) : (
              <Card padded={false}>
                {data.entries.map((entry, index) => {
                  const view = creditEntryView(entry);
                  const load = entry.load;
                  return (
                    <ListRow
                      key={entry.id}
                      title={view.label}
                      detail={view.detail}
                      figure={view.amount}
                      quiet={entry.amountCents < 0}
                      divided={index > 0}
                      onPress={
                        load === null
                          ? undefined
                          : () => router.push({ pathname: "/loads/[id]", params: { id: load.id } })
                      }
                    />
                  );
                })}
              </Card>
            )}
          </View>
        </>
      )}
      <FormAlert message={error === null ? null : messageForSignedInAction(error)} />
      {data === null && error !== null ? (
        <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
      ) : null}
    </ContentPage>
  );
}
