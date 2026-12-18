import type { AuthUser } from "@rastreio/shared";
import { Text } from "react-native";
import { ContentPage } from "@/components/content-page";
import { useAuth } from "@/features/auth/auth-context";
import { DriverHome } from "@/features/driver/driver-home";
import { LoadSplitView } from "@/features/load/load-split-view";
import { useWideWeb } from "@/navigation/use-wide-web";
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
  const wideWeb = useWideWeb();
  if (user.role === "shipper" && web && wideWeb) {
    return <LoadSplitView kind="active" />;
  }
  if (user.role === "driver" && !web) {
    return <DriverHome />;
  }
  return (
    <ContentPage title={TITLE}>
      <RoleContent role={user.role} web={web} />
    </ContentPage>
  );
}

function RoleContent({ role, web }: { role: AuthUser["role"]; web: boolean }) {
  switch (role) {
    case "driver":
      return (
        // Store links come with plan 0032.
        <Text style={[type.body, { color: colors.label }]}>
          O rastreio funciona no app do celular.
        </Text>
      );
    case "shipper":
      return web ? (
        <LoadSplitView kind="active" />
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
