import type { ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { AppBar } from "@/components/ui/app-bar";
import { colors, PAGE_MAX_WIDTH, radius, spacing, type } from "@/theme";
import { ADMIN_ROLE_LABEL } from "./admin-format";
import { useAdmin } from "./admin-session";

const TITLE = "Painel do suporte";

/** A second-level heading inside a panel page. */
export function AdminSectionHeading({ title }: { title: string }) {
  return (
    <Text
      accessibilityRole="header"
      aria-level={2}
      style={[type.headline, { color: colors.label }]}
    >
      {title}
    </Text>
  );
}

/**
 * The shell of every signed-in panel page: the graphite top bar with the panel name, who is
 * signed in and "Sair", then a readable column below.
 */
export function AdminShell({
  heading,
  onBack,
  children,
}: {
  heading?: string;
  onBack?: () => void;
  children: ReactNode;
}) {
  const { session, signOut } = useAdmin();
  if (session === null) {
    return null;
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar
        title={TITLE}
        subtitle={`${session.admin.email} · ${ADMIN_ROLE_LABEL[session.admin.role]}`}
        subtitleWraps
        onBack={onBack}
        trailing={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sair"
            onPress={signOut}
            style={({ pressed }) => ({
              minHeight: 40,
              justifyContent: "center",
              paddingHorizontal: spacing.md,
              borderRadius: radius.md,
              backgroundColor: colors.chromeDivider,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Text style={[type.callout, { color: colors.onChrome, fontWeight: "700" }]}>Sair</Text>
          </Pressable>
        }
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{
          width: "100%",
          maxWidth: PAGE_MAX_WIDTH,
          alignSelf: "center",
          padding: spacing.lg,
          gap: spacing.lg,
        }}
      >
        {heading === undefined ? null : (
          <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
            {heading}
          </Text>
        )}
        {children}
      </ScrollView>
    </View>
  );
}
