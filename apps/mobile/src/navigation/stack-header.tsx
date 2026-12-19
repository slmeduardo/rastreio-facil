import { type Href, type NativeStackHeaderProps, router } from "expo-router";
import { AppBar } from "@/components/ui/app-bar";
import { PageTitle } from "@/components/ui/page-title";
import { useAuth } from "@/features/auth/auth-context";
import { useLoginNextLanding } from "./login-next-landing";
import { useWideWeb } from "./use-wide-web";

/**
 * Screens whose back has a fixed place in the address table of spec 02, even when opened directly
 * (then only the tabs' Início is below them).
 */
const BACK_TO: Readonly<Record<string, Href>> = {
  "delete-account": "/account",
  "edit-name": "/account",
};

/** Stacked screens wider than a form on the shipper's wide website (spec 04). */
const LAYOUT: Readonly<Record<string, "page" | "full">> = {
  "loads/new": "full",
  "loads/[id]": "page",
};

/** Sections of the shipper's wide top menu that are stacked screens: the menu is the way out, no back. */
const WIDE_MENU_SECTIONS: ReadonlySet<string> = new Set(["credits"]);

/**
 * The graphite header (`AppBar`) for every screen of the root and `(auth)` stacks: the route title
 * and a back button when there is somewhere to go back to. Terms and email links stay graphite even
 * on the shipper's wide website, since they have no top menu.
 */
export function stackHeader(props: NativeStackHeaderProps) {
  return <StackHeader {...props} lightOnWideShipper={false} />;
}

/**
 * The header of the signed-in `(app)` stack: on the shipper's wide website it becomes the light page
 * title, under the top menu (spec 02).
 */
export function appStackHeader(props: NativeStackHeaderProps) {
  return <StackHeader {...props} lightOnWideShipper />;
}

function StackHeader({
  lightOnWideShipper,
  ...props
}: NativeStackHeaderProps & { lightOnWideShipper: boolean }) {
  const { options, route, navigation, back } = props;
  const { state } = useAuth();
  const wideWeb = useWideWeb();
  const loginLanding = useLoginNextLanding();
  const wideShipper = wideWeb && state.status === "signedIn" && state.user.role === "shipper";
  const title = options.title ?? route.name;
  const backTo = BACK_TO[route.name];
  const onBack =
    back === undefined
      ? undefined
      : loginLanding && route.name === "delete-account"
        ? () => navigation.goBack()
        : backTo === undefined
          ? () => navigation.goBack()
          : () => router.dismissTo(backTo);
  if (lightOnWideShipper && wideShipper) {
    return (
      <PageTitle
        title={title}
        onBack={WIDE_MENU_SECTIONS.has(route.name) ? undefined : onBack}
        layout={LAYOUT[route.name]}
      />
    );
  }
  return <AppBar title={title} onBack={onBack} />;
}
