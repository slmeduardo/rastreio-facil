import { Stack, usePathname, useRouter } from "expo-router";
import { useEffect } from "react";
import { Text, View } from "react-native";
import { colors, spacing, type } from "@/theme";
import { AdminSessionProvider, useAdmin } from "./admin-session";

/** Native platforms have no support panel: the routes only explain where it lives. */
function NativeUnavailable() {
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        padding: spacing.lg,
        backgroundColor: colors.background,
      }}
    >
      <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
        Disponível só no site.
      </Text>
    </View>
  );
}

function AdminNavigator() {
  const { session } = useAdmin();
  const pathname = usePathname();
  const router = useRouter();
  const onLogin = pathname === "/admin/login";

  useEffect(() => {
    if (session === null && !onLogin) {
      router.replace("/admin/login");
    }
  }, [session, onLogin, router]);

  if (session === null && !onLogin) {
    return null;
  }
  return <Stack screenOptions={{ headerShown: false }} />;
}

/** The support panel's own shell: separate session, no app tabs and no user auth redirect. */
export function AdminLayout() {
  if (process.env.EXPO_OS !== "web") {
    return <NativeUnavailable />;
  }
  return (
    <AdminSessionProvider>
      <AdminNavigator />
    </AdminSessionProvider>
  );
}
