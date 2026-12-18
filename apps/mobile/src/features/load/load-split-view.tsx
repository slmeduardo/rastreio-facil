import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import { useWideWeb } from "@/navigation/use-wide-web";
import { colors, spacing } from "@/theme";
import type { LoadListKind } from "./load-filters";
import { LoadList } from "./load-list";
import { LoadDetail } from "./load-screen";

const LIST_WIDTH = 360;

/** On the wide site, the list on the left (360 px) and the selected load on the right. */
export function LoadSplitView({ kind }: { kind: LoadListKind }) {
  const wideWeb = useWideWeb();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const handleVisibleChange = useCallback((ids: string[]) => {
    setSelectedId((current) => {
      if (current !== null && ids.includes(current)) {
        return current;
      }
      return ids[0] ?? null;
    });
  }, []);

  if (!wideWeb) {
    return <LoadList kind={kind} />;
  }

  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: colors.background }}>
      <ScrollView
        style={{
          width: LIST_WIDTH,
          flexGrow: 0,
          borderRightWidth: 1,
          borderRightColor: colors.separator,
        }}
        contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
      >
        <LoadList
          kind={kind}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onVisibleChange={handleVisibleChange}
        />
      </ScrollView>
      {selectedId === null ? null : (
        <View accessibilityRole="region" accessibilityLabel="Carga selecionada" style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}>
            <LoadDetail key={selectedId} id={selectedId} />
          </ScrollView>
        </View>
      )}
    </View>
  );
}
