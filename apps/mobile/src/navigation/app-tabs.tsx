import type { AuthUser } from "@rastreio/shared";
import type { Href } from "expo-router";
import { usePathname } from "expo-router";
import { TabList, TabSlot, Tabs, TabTrigger } from "expo-router/ui";
import { useEffect } from "react";
import { InTabsContext } from "@/components/in-tabs-context";
import { AppBar } from "@/components/ui/app-bar";
import { TabBar, TabBarButton } from "@/components/ui/tab-bar";
import { useAuth } from "@/features/auth/auth-context";
import { tabsFor } from "./sections";

const HISTORY_HREF: Href = "/history" as string as Href;

/** The fixed route order, so the navigator's route names do not change with the role. */
const ALL_TABS: readonly { name: "index" | "wallet" | "history" | "account"; href: Href }[] = [
  { name: "index", href: "/" },
  { name: "wallet", href: "/wallet" },
  { name: "account", href: "/account" },
  { name: "history", href: HISTORY_HREF },
];

/** The signed-in area's tabs, by role (spec 02, stage 2: the driver's tabs and the shipper's narrow tabs). */
export function AppTabs() {
  const { state } = useAuth();
  if (state.status !== "signedIn") {
    return null; // The guard only mounts the signed-in area.
  }
  return <SignedInTabs user={state.user} />;
}

function SignedInTabs({ user }: { user: AuthUser }) {
  const pathname = usePathname();
  const tabs = tabsFor(user.role);
  const active = tabs.find((tab) => tab.href === pathname) ?? tabs[0];
  const hidden = user.role === "driver" ? "history" : "wallet";
  const visualOrder = [...tabs.map((tab) => tab.name), hidden];

  useEffect(() => {
    if (process.env.EXPO_OS === "web" && typeof document !== "undefined") {
      document.title = active.title;
    }
  }, [active.title]);

  return (
    <InTabsContext.Provider value={true}>
      <Tabs>
        <AppBar
          title={active.title}
          subtitle={pathname === "/" ? `Você entrou como ${user.email}` : undefined}
        />
        <TabSlot />
        <TabList asChild>
          <TabBar order={visualOrder}>
            {ALL_TABS.map((item) => {
              const tab = tabs.find((candidate) => candidate.name === item.name);
              return tab === undefined ? (
                <TabTrigger
                  key={item.name}
                  name={item.name}
                  href={item.href}
                  accessible={false}
                  focusable={false}
                  importantForAccessibility="no-hide-descendants"
                  style={{ display: "none" }}
                />
              ) : (
                <TabTrigger key={item.name} name={item.name} href={item.href} asChild>
                  <TabBarButton icon={tab.icon} label={tab.label} />
                </TabTrigger>
              );
            })}
          </TabBar>
        </TabList>
      </Tabs>
    </InTabsContext.Provider>
  );
}
