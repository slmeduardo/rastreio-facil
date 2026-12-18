import type { NativeStackHeaderProps } from "expo-router";
import { AppBar } from "@/components/ui/app-bar";

/**
 * The graphite header (`AppBar`) for every screen of the stacks: the route title and a back button
 * when there is somewhere to go back to (spec 02).
 */
export function stackHeader({ options, route, navigation, back }: NativeStackHeaderProps) {
  return (
    <AppBar
      title={options.title ?? route.name}
      onBack={back ? () => navigation.goBack() : undefined}
    />
  );
}
