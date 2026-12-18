import { PLACE_QUERY_MIN_LENGTH, type Place, type PlaceSearchResponse } from "@rastreio/shared";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { ListRow } from "@/components/ui/list-row";
import { useAuth } from "@/features/auth/auth-context";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";
import { PlacePicker } from "./place-picker";

/** One end of a load: search and pick a result; on the web the map can mark a point too. */
export function PlaceSearch({
  label,
  selected,
  onSelect,
  near = null,
}: {
  label: "Coleta" | "Entrega";
  selected: Place | null;
  onSelect: (place: Place | null) => void;
  near?: Place | null;
}) {
  const { api, accountScope } = useAuth();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[] | null>(null);
  const [picking, setPicking] = useState(false);
  const search = useSubmit<PlaceSearchResponse>();
  const lower = label.toLowerCase();
  const web = process.env.EXPO_OS === "web";

  async function run(): Promise<void> {
    const q = query.trim();
    const scope = accountScope();
    if (q.length < PLACE_QUERY_MIN_LENGTH || scope === null) {
      return;
    }
    const result = await search.submit(() => loadApi.searchPlaces(api, scope, q));
    if (result?.ok) {
      setResults(result.data.places);
    }
  }

  if (selected !== null) {
    return (
      <Card>
        <Text style={[type.body, { color: colors.label }]}>
          {label}: {selected.label}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => onSelect(null)}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text style={[type.body, { color: colors.tint }]}>Trocar {lower}</Text>
        </Pressable>
      </Card>
    );
  }

  if (web && picking) {
    return (
      <PlacePicker
        label={label}
        initial={near}
        onConfirm={(place) => {
          setPicking(false);
          onSelect(place);
        }}
        onCancel={() => setPicking(false)}
      />
    );
  }

  return (
    <View style={{ gap: spacing.sm }}>
      <TextField
        label={label}
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          setResults(null);
        }}
        onSubmitEditing={() => void run()}
        description={`Digite ao menos ${PLACE_QUERY_MIN_LENGTH} letras do endereço.`}
      />
      <SubmitButton
        label={`Buscar ${lower}`}
        busyLabel="Buscando…"
        variant="secondary"
        busy={search.busy}
        disabled={search.coolingDown}
        onPress={() => void run()}
      />
      {web ? (
        <SubmitButton
          label={`Marcar ${lower} no mapa`}
          busyLabel="Abrindo…"
          variant="secondary"
          onPress={() => setPicking(true)}
        />
      ) : null}
      <FormAlert message={search.error === null ? null : messageForSignedInAction(search.error)} />
      {results?.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>Nenhum endereço achado.</Text>
      ) : null}
      {results !== null && results.length > 0 ? (
        <Card padded={false}>
          {results.map((place, index) => {
            const separator = place.label.indexOf(" - ");
            const title = separator === -1 ? place.label : place.label.slice(0, separator);
            const detail = separator === -1 ? undefined : place.label.slice(separator + 3);
            return (
              <ListRow
                key={place.label}
                title={title}
                detail={detail}
                divided={index > 0}
                onPress={() => onSelect(place)}
              />
            );
          })}
        </Card>
      ) : null}
    </View>
  );
}
