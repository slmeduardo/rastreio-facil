import { type Href, type NativeStackHeaderProps, router } from "expo-router";
import { AppBar } from "@/components/ui/app-bar";
import { PageTitle } from "@/components/ui/page-title";
import { useAuth } from "@/features/auth/auth-context";
import { useWideWeb } from "./use-wide-web";

/**
 * Screens whose back has a fixed place in the address table of spec 02, even when opened directly
 * (then only the tabs' Início is below them).
 */
const BACK_TO: Readonly<Record<string, Href>> = { "delete-account": "/account" };

/**
 * The graphite header (`AppBar`) for every screen of the stacks: the route title and a back button
 * when there is somewhere to go back to. On the shipper's wide website it becomes the light page
 * title, under the top menu (spec 02).
 */
export function stackHeader(props: NativeStackHeaderProps) {
  return <StackHeader {...props} />;
}

function StackHeader({ options, route, navigation, back }: NativeStackHeaderProps) {
  const { state } = useAuth();
  const wideWeb = useWideWeb();
  const wideShipper = wideWeb && state.status === "signedIn" && state.user.role === "shipper";
  const title = options.title ?? route.name;
  const backTo = BACK_TO[route.name];
  const onBack =
    back === undefined
      ? undefined
      : backTo === undefined
        ? () => navigation.goBack()
        : () => router.dismissTo(backTo);
  if (wideShipper) {
    return <PageTitle title={title} onBack={onBack} />;
  }
  return <AppBar title={title} onBack={onBack} />;
}
