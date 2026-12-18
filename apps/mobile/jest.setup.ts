// Any test that imports the default session store needs a valid API URL at module load.
process.env.EXPO_PUBLIC_API_URL = "http://localhost:3000";

// The camera cache file only needs a best-effort delete in tests.
jest.mock("expo-file-system", () => ({
  File: class {
    delete(): void {}
  },
}));

// The native map has no JS fallback: tests get plain views that keep the children and the testID.
jest.mock("@maplibre/maplibre-react-native", () => {
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  const passthrough = (name: string) => {
    const { createElement } = jest.requireActual<typeof import("react")>("react");
    const Component = (props: { children?: React.ReactNode; testID?: string }) =>
      createElement(View, { testID: props.testID ?? name }, props.children);
    Component.displayName = name;
    return Component;
  };
  return {
    Map: passthrough("maplibre-map"),
    Camera: passthrough("maplibre-camera"),
    GeoJSONSource: passthrough("maplibre-source"),
    Layer: passthrough("maplibre-layer"),
    Marker: passthrough("maplibre-marker"),
  };
});
