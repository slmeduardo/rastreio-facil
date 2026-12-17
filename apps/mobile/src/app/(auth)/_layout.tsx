import { Stack } from "expo-router";

// `anchor` is the SDK 58 name of `initialRouteName` (deprecated, with a warning).
export const unstable_settings = { anchor: "login" };

export default function AuthLayout() {
  return <Stack />;
}
