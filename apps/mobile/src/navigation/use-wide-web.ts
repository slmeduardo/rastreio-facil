import { useWindowDimensions } from "react-native";
import { WIDE_MIN_WIDTH } from "./sections";

/** True on the website with a window wide enough for the shipper's top menu (spec 02). */
export function useWideWeb(): boolean {
  const { width } = useWindowDimensions();
  return process.env.EXPO_OS === "web" && width >= WIDE_MIN_WIDTH;
}
