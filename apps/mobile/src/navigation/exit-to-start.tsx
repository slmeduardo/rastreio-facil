import { Link } from "expo-router";
import { useNavigationState } from "expo-router/react-navigation";
import { Text } from "react-native";
import { colors, type } from "@/theme";

/**
 * The way out of a route outside both groups (/terms; the email links of plans 0015 and 0017) when
 * there is nothing to go back to: opened directly (a reload, a new tab, a link from outside) or
 * left alone on the root stack after the session ended. `replace("/")` lets the guard pick the
 * group: the home signed in, the login (with its notice) signed out. Must be rendered by a
 * root-stack route.
 */
export function ExitToStart() {
  // Read from the navigation state, so it shows up when the routes below go away (guard).
  const canGoBack = useNavigationState((state) => state.index > 0);
  if (canGoBack) {
    return null;
  }
  return (
    <Link href="/" replace style={[type.body, { color: colors.tint }]}>
      <Text>Ir para o início</Text>
    </Link>
  );
}
