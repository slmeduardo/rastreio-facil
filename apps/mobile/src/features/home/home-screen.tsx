import { type AuthUser, formatCents, RULES } from "@rastreio/shared";
import { Stack } from "expo-router";
import { ScrollView, Text } from "react-native";
import { useAuth } from "@/features/auth/auth-context";
import { LogoutButton } from "@/features/auth/logout-button";
import { colors, FORM_MAX_WIDTH, spacing, type } from "@/theme";

const TITLE = "Rastreio Fácil";

/** The home by role and device (rule 1): the driver uses the phone, the shipper the website. */
export function HomeScreen() {
  const { state } = useAuth();
  if (state.status !== "signedIn") {
    return null; // The guard only mounts this signed in.
  }
  return <HomeContent user={state.user} platform={process.env.EXPO_OS} />;
}

/** `platform` is `process.env.EXPO_OS`, a prop so the tests cover the four combinations. */
export function HomeContent({ user, platform }: { user: AuthUser; platform: string | undefined }) {
  const web = platform === "web";
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{
        padding: spacing.lg,
        gap: spacing.md,
        width: "100%",
        maxWidth: FORM_MAX_WIDTH,
        alignSelf: "center",
      }}
    >
      <Stack.Title>{TITLE}</Stack.Title>
      <RoleContent role={user.role} web={web} />
      <Text selectable style={[type.footnote, { color: colors.secondaryLabel }]}>
        Você entrou como {user.email}
      </Text>
      <LogoutButton />
    </ScrollView>
  );
}

function RoleContent({ role, web }: { role: AuthUser["role"]; web: boolean }) {
  switch (role) {
    case "driver":
      return web ? (
        // Store links come with plan 0026.
        <Text style={[type.body, { color: colors.label }]}>
          O rastreio funciona no app do celular.
        </Text>
      ) : (
        <>
          <Text style={[type.title, { color: colors.label }]}>
            Conclua a carga e receba {formatCents(RULES.DRIVER_REWARD_CENTS)}
          </Text>
          <Text style={[type.body, { color: colors.secondaryLabel }]}>
            Em breve: colar o código da carga.
          </Text>
        </>
      );
    case "shipper":
      return (
        <Text style={[type.body, { color: colors.label }]}>
          {web ? "Em breve: criar uma carga." : "As telas do embarcador ficam no site."}
        </Text>
      );
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}
