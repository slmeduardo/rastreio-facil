import type { Load } from "@rastreio/shared";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { LinkButton } from "@/components/link-button";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { FilterChips } from "@/components/ui/filter-chips";
import { ListRow } from "@/components/ui/list-row";
import { useApiQuery } from "@/hooks/use-api-query";
import { useWideWeb } from "@/navigation/use-wide-web";
import { colors, spacing, type } from "@/theme";
import { filterLoads, LOAD_CHIPS, type LoadListKind } from "./load-filters";
import { loadRowView } from "./load-row";
import { LOAD_TRACKING_POLL_MS } from "./load-screen";

const pollWhileTracking = (data: { loads: readonly Load[] }) =>
  data.loads.some((load) => load.status === "tracking") ? LOAD_TRACKING_POLL_MS : null;

type LoadListProps = {
  kind: LoadListKind;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onVisibleChange?: (ids: string[]) => void;
};

/** The shipper's loads: search, phase chips and a row per load. */
export function LoadList({ kind, selectedId = null, onSelect, onVisibleChange }: LoadListProps) {
  const router = useRouter();
  const wideWeb = useWideWeb();
  const { data, error, reload } = useApiQuery(loadApi.listLoads, pollWhileTracking);
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState("all");
  const visible = useMemo(
    () => (data === null ? [] : filterLoads(data.loads, kind, chip, search)),
    [data, kind, chip, search],
  );
  const visibleIds = useMemo(() => visible.map((load) => load.id), [visible]);

  useEffect(() => {
    onVisibleChange?.(visibleIds);
  }, [visibleIds, onVisibleChange]);

  return (
    <View style={{ gap: spacing.md }}>
      {wideWeb ? null : <LinkButton href="/loads/new" label="Nova carga" />}
      <TextField
        label="Buscar por nome ou endereço"
        value={search}
        onChangeText={setSearch}
        autoCorrect={false}
        autoCapitalize="none"
      />
      <FilterChips
        label="Filtrar cargas"
        options={LOAD_CHIPS[kind]}
        value={chip}
        onChange={setChip}
      />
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
      {data !== null && data.loads.length > 0 && visible.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>
          {kind === "active" && chip === "all" && search.trim() === ""
            ? "Nenhuma carga ativa."
            : "Nenhuma carga neste filtro."}
        </Text>
      ) : null}
      {visible.length === 0 ? null : (
        <Card padded={false}>
          {visible.map((load, index) => {
            const row = loadRowView(load);
            return (
              <ListRow
                key={load.id}
                code={row.code ?? undefined}
                title={row.title}
                detail={row.detail}
                figure={row.figure ?? undefined}
                figureNote={row.figureNote ?? undefined}
                quiet={row.quiet}
                selected={load.id === selectedId}
                divided={index > 0}
                onPress={
                  onSelect !== undefined
                    ? () => onSelect(load.id)
                    : () => router.push({ pathname: "/loads/[id]", params: { id: load.id } })
                }
              />
            );
          })}
        </Card>
      )}
    </View>
  );
}
