import type { UserRole } from "@rastreio/shared";
import type { Href } from "expo-router";
import type { IconName } from "@/components/ui/icon";

/** The shipper's wide site starts here: the top menu replaces the tabs. */
export const WIDE_MIN_WIDTH = 640;

export type TabName = "index" | "wallet" | "history" | "account";

export type SectionTab = {
  /** Route name inside `(tabs)`. */
  name: TabName;
  href: Href;
  /** Label of the tab button. */
  label: string;
  /** Title of the app bar while the tab is active. */
  title: string;
  icon: IconName;
};

const HISTORY_HREF: Href = "/history" as string as Href;

const DRIVER_TABS: readonly [SectionTab, SectionTab, SectionTab] = [
  { name: "index", href: "/", label: "Início", title: "Início", icon: "home" },
  { name: "wallet", href: "/wallet", label: "Carteira", title: "Carteira", icon: "wallet" },
  { name: "account", href: "/account", label: "Conta", title: "Conta", icon: "user" },
];

const SHIPPER_TABS: readonly [SectionTab, SectionTab, SectionTab] = [
  { name: "index", href: "/", label: "Início", title: "Cargas ativas", icon: "home" },
  { name: "history", href: HISTORY_HREF, label: "Cargas", title: "Cargas", icon: "list" },
  { name: "account", href: "/account", label: "Conta", title: "Minha conta", icon: "user" },
];

/** The tabs of a role, in order. */
export function tabsFor(role: UserRole): readonly [SectionTab, SectionTab, SectionTab] {
  switch (role) {
    case "driver":
      return DRIVER_TABS;
    case "shipper":
      return SHIPPER_TABS;
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}

export type Section = "loads" | "history" | "credits" | "account" | null;

/** The top-menu section of a path: /edit-name stays in Conta, like /delete-account. */
export function sectionForPath(pathname: string): Section {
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
  if (pathname === "/account" || pathname === "/delete-account" || pathname === "/edit-name") {
    return "account";
  }
  return null;
}
