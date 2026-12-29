import type { ExpoConfig } from "expo/config";
import { parseApiBaseUrl } from "./src/config/parse-api-base-url.ts";

/**
 * Fails the build on an invalid EXPO_PUBLIC_API_URL instead of shipping a broken bundle: `expo
 * export` and EAS builds read the config with NODE_ENV=production and require https. The EAS
 * development profile (APP_VARIANT=development) is a dev client: its JS comes from the local Metro,
 * so http is accepted there. On EAS the value comes from the profile's `environment` (eas.json).
 */
parseApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, {
  isDev: process.env.NODE_ENV !== "production" || process.env.APP_VARIANT === "development",
});

/**
 * APP_VARIANT is set per EAS build profile (see eas.json).
 * The development variant gets its own bundle id, so it installs side by side
 * with the store app on the same phone.
 */
const IS_DEV = process.env.APP_VARIANT === "development";
const BUNDLE_ID = IS_DEV ? "com.rastreiofacil.app.dev" : "com.rastreiofacil.app";

const config: ExpoConfig = {
  name: IS_DEV ? "Rastreio Fácil (Dev)" : "Rastreio Fácil",
  slug: "rastreio-facil",
  owner: "slmeduardo",
  scheme: "rastreiofacil",
  version: "1.0.0",
  orientation: "portrait",
  // Light only in the MVP (DESIGN.md, "Luz de Posto"): the dark totem already covers the night.
  userInterfaceStyle: "light",
  icon: "./assets/icon.png",
  ios: {
    bundleIdentifier: BUNDLE_ID,
    supportsTablet: false,
    infoPlist: {
      UIBackgroundModes: ["location"],
      // Only the system's exempt encryption (HTTPS, Keychain): no export compliance question per build.
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: BUNDLE_ID,
    adaptiveIcon: {
      backgroundImage: "./assets/android-icon-background.png",
      foregroundImage: "./assets/android-icon-foreground.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
  },
  // EAS project, created by `eas init` (launch checklist, section 4).
  extra: { eas: { projectId: "5dffebbc-da51-42d6-814a-398a4a7e4b73" } },
  web: {
    lang: "pt-BR",
    favicon: "./assets/favicon.png",
    // The default, explicit: public/index.html (with the no-referrer meta) only applies to "single".
    output: "single",
  },
  plugins: [
    "expo-router",
    // Native map of the driver screens (0057). Not in Expo Go: needs a development build.
    "@maplibre/maplibre-react-native",
    "expo-font",
    [
      "expo-splash-screen",
      {
        image: "./assets/splash-icon.png",
        imageWidth: 200,
        backgroundColor: "#ffffff",
      },
    ],
    [
      "expo-location",
      {
        isAndroidBackgroundLocationEnabled: true,
        locationAlwaysAndWhenInUsePermission:
          "O Rastreio Fácil usa sua localização, também em segundo plano, só depois que você iniciar o rastreio de uma carga, para o embarcador acompanhar a entrega.",
        locationAlwaysPermission:
          "O Rastreio Fácil usa sua localização em segundo plano só durante o rastreio de uma carga.",
        locationWhenInUsePermission:
          "O Rastreio Fácil usa sua localização só depois que você iniciar o rastreio de uma carga.",
        // Not used: without these the plugin writes English strings.
        locationFullAccuracyPermission: false,
        motionUsagePermission: false,
      },
    ],
    [
      "expo-camera",
      {
        cameraPermission: "O Rastreio Fácil usa a câmera para fotografar o canhoto de entrega.",
        // Photos only: no microphone permission (the plugin would add one in English).
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    // No biometrics (no English NSFaceIDUsageDescription); keep the encrypted file out of the
    // Android auto backup (restored without the Keystore key, it could not be read).
    ["expo-secure-store", { faceIDPermission: false, configureAndroidBackup: true }],
  ],
  experiments: {
    typedRoutes: true,
  },
};

export default config;
