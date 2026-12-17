import { PLACE_QUERY_MIN_LENGTH, type Place, type PlaceSearchResponse } from "@rastreio/shared";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { Card, cardStyle } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { useAuth } from "@/features/auth/auth-context";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";

/** One end of a load: type, search and pick a result; coordinates only come from the search. */
export function PlaceSearch({
  label,
  selected,
  onSelect,
}: {
  label: "Coleta" | "Entrega";
  selected: Place | null;
  onSelect: (place: Place | null) => void;
}) {
  const { api, accountScope } = useAuth();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[] | null>(null);
  const search = useSubmit<PlaceSearchResponse>();
  const lower = label.toLowerCase();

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
      <FormAlert message={search.error === null ? null : messageForSignedInAction(search.error)} />
      {results?.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>Nenhum endereço achado.</Text>
      ) : null}
      {results?.map((place) => (
        <Pressable
          key={place.label}
          accessibilityRole="button"
          onPress={() => onSelect(place)}
          style={[cardStyle, { minHeight: 48, justifyContent: "center" }]}
        >
          <Text style={[type.body, { color: colors.tint }]}>{place.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
