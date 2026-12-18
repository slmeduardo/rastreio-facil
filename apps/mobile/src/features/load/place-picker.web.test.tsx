import type { Place } from "@rastreio/shared";
import L from "leaflet";
import { act } from "react";
import { AuthProvider } from "@/features/auth/auth-context";
import { click, mount } from "@/test/render-dom";
import { createTestStore, SHIPPER_SESSION } from "@/test/render-with-auth";
import { PlacePicker } from "./place-picker.web";

// Project `web` (jsdom): renders with react-native-web and reads the DOM.

// The picker imports Leaflet's stylesheet; jest has no CSS transformer.
jest.mock("leaflet/dist/leaflet.css", () => ({}));

// expo-constants reads app.config.ts (which needs EXPO_PUBLIC_API_URL) when transformed.
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

type FakeLatLng = { lat: number; lng: number };
type FakeMap = {
  container: HTMLElement | null;
  center: FakeLatLng;
  zoom: number;
  emit(event: string, payload?: unknown): void;
  remove(): void;
};
type FakeMarker = {
  draggable: { enable(): void; disable(): void };
  getLatLng(): FakeLatLng;
  setLatLng(next: unknown): FakeMarker;
  emit(event: string, payload?: unknown): void;
};
type FakeRegistry = {
  maps: FakeMap[];
  markers: FakeMarker[];
  reset(): void;
};

jest.mock("leaflet", () => {
  const toLatLng = (value: unknown): { lat: number; lng: number } => {
    if (Array.isArray(value)) {
      return { lat: Number(value[0]), lng: Number(value[1]) };
    }
    if (typeof value === "object" && value !== null && "lat" in value && "lng" in value) {
      const point = value as { lat: unknown; lng: unknown };
      return { lat: Number(point.lat), lng: Number(point.lng) };
    }
    return { lat: 0, lng: 0 };
  };

  const execute = (
    listeners: Map<string, Set<(event?: unknown) => void>>,
    event: string,
    payload?: unknown,
  ) => {
    for (const listener of listeners.get(event) ?? []) {
      listener(payload);
    }
  };

  const maps: FakeMap[] = [];
  const markers: FakeMarker[] = [];

  class FakeMap {
    readonly container: HTMLElement | null;
    center: { lat: number; lng: number } = { lat: 0, lng: 0 };
    zoom = 13;
    private readonly listeners = new Map<string, Set<(event?: unknown) => void>>();

    constructor(container: HTMLElement, options?: { center?: unknown; zoom?: number }) {
      this.container = container;
      if (options?.center !== undefined) {
        this.center = toLatLng(options.center);
      }
      if (options?.zoom !== undefined) {
        this.zoom = options.zoom;
      }
      maps.push(this);
    }

    setView(center: unknown, zoom?: number): this {
      this.center = toLatLng(center);
      if (zoom !== undefined) {
        this.zoom = zoom;
      }
      return this;
    }

    getCenter(): { lat: number; lng: number } {
      return { ...this.center };
    }

    getZoom(): number {
      return this.zoom;
    }

    addLayer(): this {
      return this;
    }

    removeLayer(): this {
      return this;
    }

    invalidateSize(): this {
      return this;
    }

    fitBounds(): this {
      return this;
    }

    on(event: string, listener: (event?: unknown) => void): this {
      const set = this.listeners.get(event) ?? new Set<(event?: unknown) => void>();
      set.add(listener);
      this.listeners.set(event, set);
      return this;
    }

    off(event: string, listener: (event?: unknown) => void): this {
      this.listeners.get(event)?.delete(listener);
      return this;
    }

    emit(event: string, payload?: unknown): void {
      execute(this.listeners, event, payload);
    }

    remove(): void {
      this.listeners.clear();
    }
  }

  class FakeMarker {
    readonly draggable = { enable: () => undefined, disable: () => undefined };
    private position: { lat: number; lng: number };
    private readonly listeners = new Map<string, Set<(event?: unknown) => void>>();

    constructor(latlng: unknown) {
      this.position = toLatLng(latlng);
      markers.push(this);
    }

    addTo(): this {
      return this;
    }

    on(event: string, listener: (event?: unknown) => void): this {
      const set = this.listeners.get(event) ?? new Set<(event?: unknown) => void>();
      set.add(listener);
      this.listeners.set(event, set);
      return this;
    }

    off(event: string, listener: (event?: unknown) => void): this {
      this.listeners.get(event)?.delete(listener);
      return this;
    }

    bindPopup(): this {
      return this;
    }

    setIcon(): this {
      return this;
    }

    getLatLng(): { lat: number; lng: number } {
      return { ...this.position };
    }

    setLatLng(next: unknown): this {
      this.position = toLatLng(next);
      return this;
    }

    remove(): this {
      return this;
    }

    emit(event: string, payload?: unknown): void {
      execute(this.listeners, event, payload ?? { target: this, latlng: this.getLatLng() });
    }
  }

  const toLatLngArgs = (lat: unknown, lng?: unknown): { lat: number; lng: number } => {
    if (Array.isArray(lat)) {
      return toLatLng(lat);
    }
    if (typeof lat === "object" && lat !== null) {
      return toLatLng(lat);
    }
    return { lat: Number(lat), lng: Number(lng) };
  };

  const leaflet = {
    map: jest.fn(
      (container: HTMLElement, options?: { center?: unknown; zoom?: number }) =>
        new FakeMap(container, options),
    ),
    tileLayer: jest.fn(() => {
      const layer = { addTo: () => layer, on: () => layer };
      return layer;
    }),
    marker: jest.fn((latlng: unknown) => new FakeMarker(latlng)),
    divIcon: jest.fn((options?: unknown) => ({ options })),
    icon: jest.fn((options?: unknown) => ({ options })),
    latLng: jest.fn((lat: unknown, lng?: unknown) => toLatLngArgs(lat, lng)),
    latLngBounds: jest.fn((points: unknown) => ({ points, extend: () => undefined })),
    __fake: {
      maps,
      markers,
      reset() {
        maps.length = 0;
        markers.length = 0;
      },
    },
  };

  return { __esModule: true, default: leaflet, ...leaflet };
});

const fake = (L as unknown as { __fake: FakeRegistry }).__fake;

const INITIAL: Place = { label: "Ponto inicial", lat: -23.5, lng: -46.6 };
const DRAGGED: Place = { label: "Ponto arrastado", lat: -23.5617, lng: -46.6559 };
const CLICKED: Place = { label: "Ponto clicado", lat: -23.6, lng: -46.7 };
const REVERSED_DRAGGED: Place = {
  label: "Praça da Sé - São Paulo, SP",
  lat: DRAGGED.lat,
  lng: DRAGGED.lng,
};
const REVERSED_CLICKED: Place = {
  label: "Rua Nova - São Paulo, SP",
  lat: CLICKED.lat,
  lng: CLICKED.lng,
};

function reverseRoute(position: { lat: number; lng: number }): string {
  return `GET /places/reverse?lat=${position.lat}&lng=${position.lng}`;
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

async function waitFor<T>(probe: () => T | null, description: string): Promise<T> {
  const deadline = Date.now() + 1000;
  for (;;) {
    const immediate = probe();
    if (immediate !== null) {
      return immediate;
    }
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${description}`);
    }
    await settle();
  }
}

function buttonWithText(label: string): HTMLElement {
  const match = Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"]')).find(
    (element) => (element.textContent ?? "").trim() === label,
  );
  if (match === undefined) {
    throw new Error(`No button ${label}`);
  }
  return match;
}

async function openPicker() {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  const { store, http } = createTestStore({ session: SHIPPER_SESSION });
  const me = { status: 200, body: { user: SHIPPER_SESSION.user } };
  http.script("GET /auth/me", me, me);
  await store.hydrate();
  await mount(
    <AuthProvider store={store}>
      <PlacePicker label="Coleta" initial={INITIAL} onConfirm={onConfirm} onCancel={onCancel} />
    </AuthProvider>,
  );
  return { store, http, onConfirm, onCancel };
}

async function waitForMap(): Promise<{ map: FakeMap; marker: FakeMarker }> {
  await waitFor(
    () => document.querySelector<HTMLElement>('[aria-label="Mapa para marcar a coleta"]'),
    "the map",
  );
  const map = await waitFor(() => fake.maps[0] ?? null, "the Leaflet map");
  const marker = await waitFor(() => fake.markers[0] ?? null, "the draggable marker");
  return { map, marker };
}

describe("AC-04.4 — endereço pelo mapa", () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
    fake.reset();
  });

  it("AC-04.4 arrastar o pino e confirmar busca o endereço novo e devolve o place da API", async () => {
    const { http, onConfirm } = await openPicker();
    const { marker } = await waitForMap();
    http.script(reverseRoute(DRAGGED), { status: 200, body: { place: REVERSED_DRAGGED } });

    await act(async () => {
      marker.setLatLng(DRAGGED);
      marker.emit("dragend");
    });
    await click(buttonWithText("Confirmar coleta"));

    await waitFor(() => (onConfirm.mock.calls.length > 0 ? true : null), "onConfirm");
    expect(http.callsTo(reverseRoute(DRAGGED))).toHaveLength(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(REVERSED_DRAGGED);
  });

  it("AC-04.4 clicar no mapa move o pino e confirmar usa a posição clicada", async () => {
    const { http, onConfirm } = await openPicker();
    const { map, marker } = await waitForMap();
    http.script(reverseRoute(CLICKED), { status: 200, body: { place: REVERSED_CLICKED } });

    await act(async () => {
      map.emit("click", { latlng: CLICKED });
    });
    expect(marker.getLatLng()).toEqual({ lat: CLICKED.lat, lng: CLICKED.lng });
    await click(buttonWithText("Confirmar coleta"));

    await waitFor(() => (onConfirm.mock.calls.length > 0 ? true : null), "onConfirm");
    expect(http.callsTo(reverseRoute(CLICKED))).toHaveLength(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(REVERSED_CLICKED);
  });

  it("AC-04.4 erro da busca reversa aparece como alerta e não confirma", async () => {
    const { http, onConfirm } = await openPicker();
    const { marker } = await waitForMap();
    http.script(reverseRoute(DRAGGED), {
      status: 500,
      body: { code: "internal_error" },
    });

    await act(async () => {
      marker.setLatLng(DRAGGED);
      marker.emit("dragend");
    });
    await click(buttonWithText("Confirmar coleta"));

    const alert = await waitFor(
      () => document.querySelector<HTMLElement>('[role="alert"]'),
      "the error alert",
    );
    expect((alert.textContent ?? "").trim()).not.toBe("");
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("AC-04.4 Voltar à busca chama onCancel", async () => {
    const { onCancel, onConfirm } = await openPicker();
    await waitForMap();

    await click(buttonWithText("Voltar à busca"));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
