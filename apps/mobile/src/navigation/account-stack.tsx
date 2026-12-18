import type { Href } from "expo-router";
import { router, Stack, useNavigation, usePathname } from "expo-router";
import {
  CommonActions,
  type NavigationState,
  type PartialState,
  type Route,
} from "expo-router/react-navigation";
import { useLayoutEffect, useState } from "react";
import { View } from "react-native";
import { TopMenu, type TopMenuItem } from "@/components/ui/top-menu";
import { useAuth } from "@/features/auth/auth-context";
import { APP_GROUP, APP_HOME, APP_TABS } from "./route-names";
import { appStackHeader } from "./stack-header";
import { useWideWeb } from "./use-wide-web";

/** The fixed order of the tab routes (all four are always declared; one is hidden by role). */
const TAB_ROUTE_NAMES = ["index", "wallet", "account", "history"];

const HISTORY_HREF: Href = "/history" as string as Href;
const CREDITS_HREF: Href = "/credits" as string as Href;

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

type Section = "loads" | "history" | "credits" | "account" | null;

function sectionForPath(pathname: string): Section {
  if (pathname === "/") {
    return "loads";
  }
  if (pathname === "/loads/new") {
    return null;
  }
  if (pathname.startsWith("/loads/")) {
    return "loads";
  }
  if (pathname === "/history") {
    return "history";
  }
  if (pathname === "/credits") {
    return "credits";
  }
  if (pathname === "/account" || pathname === "/delete-account") {
    return "account";
  }
  return null;
}

/** Closes any screen above the tabs before switching sections, so the stack never stacks `(tabs)`. */
function goToSection(href: Href): void {
  if (router.canDismiss()) {
    router.dismissAll();
  }
  router.navigate(href);
}

function ShipperTopMenu() {
  const pathname = usePathname();
  const section = sectionForPath(pathname);
  const items: TopMenuItem[] = [
    {
      key: "loads",
      label: "Cargas",
      current: section === "loads",
      onPress: () => goToSection("/"),
    },
    {
      key: "history",
      label: "Histórico",
      current: section === "history",
      onPress: () => goToSection(HISTORY_HREF),
    },
    {
      key: "credits",
      label: "Créditos",
      current: section === "credits",
      onPress: () => goToSection(CREDITS_HREF),
    },
    {
      key: "account",
      label: "Conta",
      current: section === "account",
      onPress: () => goToSection("/account"),
    },
  ];
  return (
    <TopMenu
      brand="Rastreio Fácil"
      items={items}
      action={{ label: "Nova carga", onPress: () => router.navigate("/loads/new") }}
    />
  );
}

/**
 * The signed-in area, started over whenever the account changes. A switch from account A to B (a
 * sign-in over another session) does not pass the guard, so this resets both: the components (the
 * key: a form started by A is never sent as B) and the navigation state the root stack keeps for
 * "(app)" (A's route, params and back stack). Nothing is drawn until the reset: no route of A is
 * ever rendered with B's session. The same account (a sign-in again, `refreshUser`) keeps both.
 *
 * On the wide website the shipper gets the top menu above every signed-in screen (spec 02).
 */
export function AccountStack() {
  const { state } = useAuth();
  const rootNavigation = useNavigation("/"); // the root stack, where "(app)" keeps its state
  const wideWeb = useWideWeb();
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
  const wideShipper = wideWeb && state.status === "signedIn" && state.user.role === "shipper";
  return (
    <View style={{ flex: 1 }}>
      {wideShipper ? <ShipperTopMenu /> : null}
      <View style={{ flex: 1 }}>
        <Stack key={userId} screenOptions={{ header: appStackHeader }}>
          {/* The tabs draw their own AppBar (or, on the wide site, the page title). */}
          <Stack.Screen name={APP_TABS} options={{ headerShown: false }} />
        </Stack>
      </View>
    </View>
  );
}
