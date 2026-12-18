import { Redirect } from "expo-router";
import { DriverGalleryScreen } from "@/features/design-system/driver-gallery-screen";

/** /driver-gallery: dev-only gallery of the driver screens with synthetic data. */
export default function DriverGalleryRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <DriverGalleryScreen />;
}
