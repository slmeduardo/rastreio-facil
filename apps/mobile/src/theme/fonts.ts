import { ArchivoNarrow_600SemiBold } from "@expo-google-fonts/archivo-narrow/600SemiBold";
import { ArchivoNarrow_700Bold } from "@expo-google-fonts/archivo-narrow/700Bold";
import { useFonts } from "expo-font";

// Archivo Narrow only for numbers (DESIGN.md); text keeps the system font. Each weight is its own
// family, so a style sets `fontFamily` and never `fontWeight` with these.
export const fonts = {
  numSemiBold: "ArchivoNarrow_600SemiBold",
  numBold: "ArchivoNarrow_700Bold",
} as const;

/** Loads the number font; `true` once it is ready or failed (then the system font shows). */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    [fonts.numSemiBold]: ArchivoNarrow_600SemiBold,
    [fonts.numBold]: ArchivoNarrow_700Bold,
  });
  return loaded || error !== null;
}
