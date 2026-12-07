import { type AuthUser, formatCents, RULES } from "@rastreio/shared";
import { Link } from "expo-router";
import { Text } from "react-native";
import { ContentPage } from "@/components/content-page";
import { useAuth } from "@/features/auth/auth-context";
import { LogoutButton } from "@/features/auth/logout-button";
import { LoadList } from "@/features/load/load-list";
import { colors, type } from "@/theme";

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
    <ContentPage title={TITLE}>
      <RoleContent role={user.role} web={web} />
      <Link href="/account" style={[type.body, { color: colors.tint }]}>
        <Text>Minha conta</Text>
      </Link>
      <Text selectable style={[type.footnote, { color: colors.secondaryLabel }]}>
        Você entrou como {user.email}
      </Text>
      <LogoutButton />
    </ContentPage>
  );
}

function RoleContent({ role, web }: { role: AuthUser["role"]; web: boolean }) {
  switch (role) {
    case "driver":
      return web ? (
        // Store links come with plan 0032.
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
      return web ? (
        <LoadList />
      ) : (
        <Text style={[type.body, { color: colors.label }]}>
          As telas do embarcador ficam no site.
        </Text>
      );
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}
