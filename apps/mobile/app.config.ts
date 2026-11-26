import type { ExpoConfig } from "expo/config";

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
  scheme: "rastreiofacil",
  version: "1.0.0",
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  ios: {
    bundleIdentifier: BUNDLE_ID,
    supportsTablet: false,
    infoPlist: {
      UIBackgroundModes: ["location"],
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
  web: {
    favicon: "./assets/favicon.png",
  },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      { image: "./assets/splash-icon.png", imageWidth: 200, backgroundColor: "#ffffff" },
    ],
    [
      "expo-location",
      {
        isAndroidBackgroundLocationEnabled: true,
        locationAlwaysAndWhenInUsePermission:
          "O Rastreio Fácil usa sua localização durante a carga para que o embarcador acompanhe a entrega.",
        locationWhenInUsePermission:
          "O Rastreio Fácil usa sua localização para encontrar o ponto de coleta.",
      },
    ],
    [
      "expo-camera",
      { cameraPermission: "O Rastreio Fácil usa a câmera para fotografar o canhoto de entrega." },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
};

export default config;
