import { Stack, useNavigation } from "expo-router";
import {
  CommonActions,
  type NavigationState,
  type PartialState,
  type Route,
} from "expo-router/react-navigation";
import { useLayoutEffect, useState } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { APP_GROUP, APP_HOME, APP_TABS } from "./route-names";
import { stackHeader } from "./stack-header";

/** The fixed order of the tab routes (all four are always declared; one is hidden by role). */
const TAB_ROUTE_NAMES = ["index", "wallet", "account", "history"];

/** "(app)" → "(tabs)" (Início), with a new key and nothing to go back to. */
const APP_AT_HOME: Omit<Route<string>, "key"> & { state: PartialState<NavigationState> } = {
  name: APP_GROUP,
  state: {
    index: 0,
    routes: [
      {
        name: APP_TABS,
        state: {
          index: 0,
          routeNames: TAB_ROUTE_NAMES,
          routes: [{ name: APP_HOME }],
        },
      },
    ],
  },
};

/**
 * The signed-in area, started over whenever the account changes. A switch from account A to B (a
 * sign-in over another session) does not pass the guard, so this resets both: the components (the
 * key: a form started by A is never sent as B) and the navigation state the root stack keeps for
 * "(app)" (A's route, params and back stack). Nothing is drawn until the reset: no route of A is
 * ever rendered with B's session. The same account (a sign-in again, `refreshUser`) keeps both.
 */
export function AccountStack() {
  const { state } = useAuth();
  const rootNavigation = useNavigation("/"); // the root stack, where "(app)" keeps its state
  const userId = state.status === "signedIn" ? state.user.id : null;
  const [shownFor, setShownFor] = useState(userId);
  useLayoutEffect(() => {
    if (userId !== null && userId !== shownFor) {
      // The router ignores a partial RESET (with a warning): the payload is the whole root state.
      const root = rootNavigation.getState();
      if (root !== undefined) {
        rootNavigation.dispatch(CommonActions.reset({ ...root, index: 0, routes: [APP_AT_HOME] }));
      }
      // eslint-disable-next-line react-hooks/set-state-in-effect -- draws only after the reset
      setShownFor(userId);
    }
  }, [rootNavigation, userId, shownFor]);
  if (userId === null || userId !== shownFor) {
    return null; // never draws a route of the previous account for the new one
  }
  return (
    <Stack key={userId} screenOptions={{ header: stackHeader }}>
      {/* The tabs draw their own AppBar. */}
      <Stack.Screen name={APP_TABS} options={{ headerShown: false }} />
    </Stack>
  );
}
