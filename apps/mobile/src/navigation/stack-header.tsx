import type { NativeStackHeaderProps } from "expo-router";
import { AppBar } from "@/components/ui/app-bar";
import { PageTitle } from "@/components/ui/page-title";
import { useAuth } from "@/features/auth/auth-context";
import { useWideWeb } from "./use-wide-web";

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
  const onBack = back ? () => navigation.goBack() : undefined;
  if (wideShipper) {
    return <PageTitle title={title} onBack={onBack} />;
  }
  return <AppBar title={title} onBack={onBack} />;
}
