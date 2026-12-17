import { Redirect } from "expo-router";
import { DesignSystemScreen } from "@/features/design-system/design-system-screen";

/** /design-system: the component gallery, only in development builds and `pnpm web`. */
export default function DesignSystemRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <DesignSystemScreen />;
}
