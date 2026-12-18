import type { AuthUser } from "@rastreio/shared";
import type { Href } from "expo-router";
import { usePathname } from "expo-router";
import { TabList, TabSlot, Tabs, TabTrigger } from "expo-router/ui";
import { useState } from "react";
import { InTabsContext } from "@/components/in-tabs-context";
import { AppBar } from "@/components/ui/app-bar";
import { PageTitle } from "@/components/ui/page-title";
import { TabBar, TabBarButton } from "@/components/ui/tab-bar";
import { useAuth } from "@/features/auth/auth-context";
import { tabsFor } from "./sections";
import { TabChromeProvider, useTabsHidden } from "./tab-chrome";
import { useWideWeb } from "./use-wide-web";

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
  return (
    <TabChromeProvider>
      <SignedInTabs user={state.user} />
    </TabChromeProvider>
  );
}

/**
 * AC-03.2: Início shows "Olá, {name}" (driver) or the company name (shipper) with the whole email
 * right below; without a name, "Você entrou como {email}". Conta's subtitle is the name (no "Olá")
 * or the email without a name.
 */
function subtitleFor(user: AuthUser, tab: (typeof ALL_TABS)[number]["name"]): string | undefined {
  const name = user.name !== null && user.name.length > 0 ? user.name : null;
  if (tab === "index") {
    if (name === null) {
      return `Você entrou como ${user.email}`;
    }
    const greeting = user.role === "driver" ? `Olá, ${name}` : name;
    return `${greeting}\n${user.email}`;
  }
  if (tab === "account") {
    return name ?? user.email;
  }
  return undefined;
}

function SignedInTabs({ user }: { user: AuthUser }) {
  const pathname = usePathname();
  const wideWeb = useWideWeb();
  const tabsHidden = useTabsHidden();
  const tabs = tabsFor(user.role);
  // Above the tabs (a stacked screen) the pathname matches no tab: keep the last tab, so the
  // covered header does not change while that screen opens or is swiped away.
  const matched = tabs.find((tab) => tab.href === pathname);
  const [last, setLast] = useState(matched ?? tabs[0]);
  if (matched !== undefined && matched !== last) {
    setLast(matched);
  }
  const active = matched ?? last;
  const hidden = user.role === "driver" ? "history" : "wallet";
  const visualOrder = [...tabs.map((tab) => tab.name), hidden];
  const wideShipper = wideWeb && user.role === "shipper";
  // Only the phone draws the driver's own Início (spec 05); the site keeps the shared header.
  const ownDriverHeader =
    user.role === "driver" && active.name === "index" && process.env.EXPO_OS !== "web";
  const hideTabBar = wideShipper || tabsHidden;
  const title = wideShipper && active.name === "history" ? "Histórico" : active.title;
  const subtitle = subtitleFor(user, active.name);

  return (
    <InTabsContext.Provider value={true}>
      <Tabs>
        {wideShipper ? (
          <PageTitle
            title={title}
            subtitle={subtitle}
            // Início and Histórico are the list beside the load; Conta is a form.
            layout={active.name === "account" ? "form" : "full"}
          />
        ) : ownDriverHeader ? null : (
          <AppBar title={active.title} subtitle={subtitle} subtitleWraps />
        )}
        <TabSlot />
        {hideTabBar ? (
          // The triggers stay mounted to register the routes, hidden and out of the a11y tree.
          <TabList
            style={{ display: "none" }}
            aria-hidden
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {ALL_TABS.map((item) => (
              <TabTrigger
                key={item.name}
                name={item.name}
                href={item.href}
                accessible={false}
                focusable={false}
                importantForAccessibility="no-hide-descendants"
                style={{ display: "none" }}
              />
            ))}
          </TabList>
        ) : (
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
        )}
      </Tabs>
    </InTabsContext.Provider>
  );
}
