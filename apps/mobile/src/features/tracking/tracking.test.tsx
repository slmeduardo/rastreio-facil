import type { DriverActiveLoad, DriverLoad, TrackingPoint } from "@rastreio/shared";
import { act, render } from "@testing-library/react-native";
import * as Location from "expo-location";
import { fireEvent, screen } from "expo-router/testing-library";
import { type Ref, useEffect } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { recordServerTime } from "@/api/server-clock";
import { AuthProvider } from "@/features/auth/auth-context";
import { LOCAL_DATA_CLEANERS } from "@/features/auth/local-data";
import { ReceiptCamera } from "@/features/driver/receipt-camera";
import {
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
} from "@/test/render-with-auth";
import * as updates from "./location-updates";
import { type ReceiptFlow, useReceipt } from "./receipt-flow";
import { startTracking, syncTracking } from "./tracking-control";
import { trackingStore } from "./tracking-store";
import { uploadPending, uploadQueue } from "./upload-queue";

const mockTakePictureAsync = jest.fn(async (_options?: unknown) => ({
  base64: "/9j/",
  uri: "file:///cache/photo.jpg",
}));

jest.mock("expo-camera", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View: NativeView } = jest.requireActual<typeof import("react-native")>("react-native");
  const MockCameraView = React.forwardRef(function MockCameraView(
    props: { style?: StyleProp<ViewStyle> },
    ref: Ref<{ takePictureAsync(options: unknown): Promise<unknown> }>,
  ) {
    React.useImperativeHandle(ref, () => ({
      takePictureAsync: (options: unknown) => mockTakePictureAsync(options),
    }));
    return React.createElement(NativeView, { testID: "camera-preview", style: props.style });
  });
  return {
    CameraView: MockCameraView,
    useCameraPermissions: () => [{ granted: true }, jest.fn(async () => ({ granted: true }))],
  };
});

jest.mock("expo-location", () => ({
  Accuracy: { High: 4, Balanced: 2 },
  ActivityType: { AutomotiveNavigation: 1 },
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestBackgroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getBackgroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  hasStartedLocationUpdatesAsync: jest.fn(async () => false),
  startLocationUpdatesAsync: jest.fn(async () => {}),
  stopLocationUpdatesAsync: jest.fn(async () => {}),
}));

jest.mock("./location-updates", () => ({
  requestLocationPermission: jest.fn(async () => true),
  requestForegroundLocationPermission: jest.fn(async () => true),
  hasLocationPermission: jest.fn(async () => true),
  startLocationUpdates: jest.fn(async () => {}),
  stopLocationUpdates: jest.fn(async () => {}),
  currentPosition: jest.fn(async () => ({
    lat: 1,
    lng: 1,
    isMocked: false,
    timestamp: 1_767_609_600_000,
    isLastKnown: false,
  })),
}));

jest.mock("./tracking-store", () => {
  let active: unknown = null;
  let points: { recordedAt: string }[] = [];
  let receipt: unknown = null;
  let refusal: string | null = null;
  let snapshot: { userId: string; load: unknown } | null = null;
  return {
    trackingStore: {
      getActive: async () => active,
      setActive: async (next: unknown) => {
        active = next;
        points = [];
      },
      setLoadSnapshot: async (userId: string, load: unknown) => {
        snapshot = { userId, load };
      },
      getLoadSnapshot: async (userId: string) =>
        snapshot !== null && snapshot.userId === userId ? snapshot.load : null,
      removeLoadSnapshot: async () => {
        snapshot = null;
      },
      add: async (_loadId: string, added: { recordedAt: string }[]) => {
        points.push(...added);
      },
      oldest: async (limit: number) => points.slice(0, limit),
      remove: async (times: string[]) => {
        points = points.filter((point) => !times.includes(point.recordedAt));
      },
      setReceipt: async (loadId: string, next: unknown) => {
        if (active === null || (active as { loadId?: string }).loadId !== loadId) {
          return false;
        }
        receipt = next;
        refusal = null;
        return true;
      },
      getReceipt: async () => receipt,
      removeReceipt: async () => {
        receipt = null;
      },
      setReceiptRefusal: async (code: string) => {
        refusal = code;
      },
      getReceiptRefusal: async () => refusal,
      removeReceiptRefusal: async () => {
        refusal = null;
      },
      count: async () => points.length,
      clear: async () => {
        receipt = null;
        refusal = null;
        active = null;
        points = [];
        snapshot = null;
      },
    },
  };
});

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const POINTS_ROUTE = `POST /driver/loads/${LOAD_ID}/points`;
const answer = (status: "linked" | "tracking"): DriverActiveLoad => ({
  load: {
    id: LOAD_ID,
    status,
    name: null,
    pickup: { address: "A", lat: 0, lng: 0 },
    dropoff: { address: "B", lat: 1, lng: 1 },
    rewardCents: 700,
    addressChanges: [],
    trackingEndsAt: status === "tracking" ? "2099-12-23T12:00:00.000Z" : null,
  },
});
const points = (count: number): TrackingPoint[] =>
  Array.from({ length: count }, (_, i) => ({
    recordedAt: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString(),
    lat: 1,
    lng: 2,
  }));
const OK = { status: 200, body: { accepted: 1, ignored: 0 } };
const PHOTO_LOAD: DriverLoad = {
  id: LOAD_ID,
  status: "tracking",
  name: null,
  pickup: { address: "A", lat: 0, lng: 0 },
  dropoff: { address: "B", lat: 1, lng: 1 },
  rewardCents: 700,
  addressChanges: [],
  trackingEndsAt: "2099-12-23T12:00:00.000Z",
};

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, bottom: 0, right: 0 },
};
const latestReceipt: { current: ReceiptFlow | null } = { current: null };

function ReceiptHarness({ load }: { load: DriverLoad }) {
  const flow = useReceipt(load, () => {});
  useEffect(() => {
    latestReceipt.current = flow;
  }, [flow]);
  return <ReceiptCamera flow={flow} distanceToDropoff={0} />;
}

beforeEach(async () => {
  jest.clearAllMocks();
  await trackingStore.clear();
  latestReceipt.current = null;
  recordServerTime(Date.now(), Date.now(), Date.now());
});

afterEach(() => {
  jest.useRealTimers();
});

it("asks for nothing and collects nothing before the consent", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script(
    "GET /driver/load",
    { status: 200, body: answer("linked") },
    { status: 200, body: answer("tracking") },
  );
  http.script(`POST /driver/loads/${LOAD_ID}/tracking`, {
    status: 200,
    body: answer("tracking"),
  });
  await renderWithAuth(store);

  await fireEvent.press(screen.getByRole("button", { name: "Iniciar rastreio agora" }));
  await flush();
  expect(updates.requestLocationPermission).not.toHaveBeenCalled();
  expect(updates.startLocationUpdates).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole("button", { name: "Continuar" }));
  await flush();
  expect(updates.requestLocationPermission).not.toHaveBeenCalled();
  expect(updates.startLocationUpdates).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole("button", { name: "Permitir e iniciar" }));
  await flush();
  await flush();

  expect(updates.startLocationUpdates).toHaveBeenCalled();
  expect(await trackingStore.getActive()).toEqual({ loadId: LOAD_ID, userId: DRIVER.id });
  expect(screen.getByText(/Rastreio ligado/)).toBeOnTheScreen();
});

it("uploads in batches, keeps what failed and retries it", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.add(LOAD_ID, points(501));

  http.script(POINTS_ROUTE, OK, "network", OK);
  await expect(uploadQueue(store.api, scope)).resolves.toBe("kept");
  expect(await trackingStore.oldest(1000)).toHaveLength(1);
  await expect(uploadQueue(store.api, scope)).resolves.toBe("sent");

  const sizes = http
    .callsTo(POINTS_ROUTE)
    .map((call) => JSON.parse(call.init.body ?? "").points.length);
  expect(sizes).toEqual([500, 1, 1]);
});

it("AC-14.6 points answered 404 end tracking and wipe the queue", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.add(LOAD_ID, points(1));
  http.script(POINTS_ROUTE, { status: 404, body: { code: "not_found" } });

  await expect(uploadQueue(store.api, scope)).resolves.toBe("ended");
  expect(updates.stopLocationUpdates).toHaveBeenCalled();
  expect(await trackingStore.getActive()).toBeNull();
  expect(await trackingStore.oldest(10)).toEqual([]);
});

describe("AC-23.2 — GPS que não responde", () => {
  const LAST_KNOWN_AT = 1_767_609_540_000;
  const LAST_KNOWN = {
    coords: { latitude: -23.9, longitude: -46.3 },
    mocked: false,
    timestamp: LAST_KNOWN_AT,
  } as unknown as Location.LocationObject;

  it("AC-23.2 waits at most 20 s for a fresh position and then uses the last known one up to 10 min", async () => {
    jest.useFakeTimers();
    const actual = jest.requireActual<typeof import("./location-updates")>("./location-updates");
    jest
      .mocked(Location.getCurrentPositionAsync)
      .mockImplementationOnce(() => new Promise(() => {}));
    jest.mocked(Location.getLastKnownPositionAsync).mockResolvedValueOnce(LAST_KNOWN);
    let settled: unknown = null;
    const pending = actual.currentPosition().then((position) => {
      settled = position;
      return position;
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(19_999);
    });
    expect(settled).toBeNull();
    expect(Location.getLastKnownPositionAsync).not.toHaveBeenCalled();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    await expect(pending).resolves.toEqual({
      lat: -23.9,
      lng: -46.3,
      isMocked: false,
      timestamp: LAST_KNOWN_AT,
      isLastKnown: true,
    });
    expect(Location.getLastKnownPositionAsync).toHaveBeenCalledWith({ maxAge: 600_000 });
  });

  it("AC-23.2 returns the fresh position's own timestamp and marks it as current", async () => {
    const fresh = {
      coords: { latitude: -23.8, longitude: -46.2 },
      mocked: false,
      timestamp: LAST_KNOWN_AT + 10_000,
    } as unknown as Location.LocationObject;
    jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce(fresh);
    const actual = jest.requireActual<typeof import("./location-updates")>("./location-updates");

    await expect(actual.currentPosition()).resolves.toEqual({
      lat: -23.8,
      lng: -46.2,
      isMocked: false,
      timestamp: LAST_KNOWN_AT + 10_000,
      isLastKnown: false,
    });
  });

  it("AC-23.2 rejects when the 20 s pass and there is no last known position", async () => {
    jest.useFakeTimers();
    const actual = jest.requireActual<typeof import("./location-updates")>("./location-updates");
    jest
      .mocked(Location.getCurrentPositionAsync)
      .mockImplementationOnce(() => new Promise(() => {}));
    jest.mocked(Location.getLastKnownPositionAsync).mockResolvedValueOnce(null);
    const pending = actual.currentPosition();
    const assertion = expect(pending).rejects.toThrow();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20_000);
    });
    await assertion;
  });

  it("AC-23.2 shows the GPS error with the camera freed to try again when no position is found", async () => {
    jest.useFakeTimers();
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await store.hydrate();
    jest.mocked(updates.currentPosition).mockRejectedValueOnce(new Error("no location"));
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <AuthProvider store={store}>
          <ReceiptHarness load={PHOTO_LOAD} />
        </AuthProvider>
      </SafeAreaProvider>,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Fotografar canhoto" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Tirar foto e enviar" }));
    await flush();
    await flush();

    expect(screen.getByRole("header", { name: "Sem localização agora" })).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Não conseguimos saber onde você está. Vá para um lugar aberto e tente de novo.",
      ),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Tentar de novo" }));
    await flush();
    expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();
    expect(await trackingStore.getReceipt()).toBeNull();
  });

  it("AC-23.2 keeps Cancelar working while the photo waits for the GPS", async () => {
    jest.useFakeTimers();
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await store.hydrate();
    jest.mocked(updates.currentPosition).mockImplementationOnce(
      (signal?: AbortSignal) =>
        new Promise<never>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <AuthProvider store={store}>
          <ReceiptHarness load={PHOTO_LOAD} />
        </AuthProvider>
      </SafeAreaProvider>,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Fotografar canhoto" }));
    await flush();
    expect(screen.getByText("Enquadre o canhoto inteiro")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Tirar foto e enviar" }));
    await flush();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeEnabled();

    await fireEvent.press(screen.getByRole("button", { name: "Cancelar" }));
    await flush();
    await flush();

    expect(screen.queryByText("Enquadre o canhoto inteiro")).toBeNull();
    expect(screen.getByText("Entregou? Envie o canhoto.")).toBeOnTheScreen();
    expect(await trackingStore.getReceipt()).toBeNull();
  });
});

it("AC-23.1 an offline snapshot does not wipe the queue when it does not match the active tracking", async () => {
  const { store } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.add(LOAD_ID, points(2));
  const staleLinked: DriverLoad = { ...PHOTO_LOAD, status: "linked" };

  await expect(syncTracking(store.api, scope, staleLinked, true)).resolves.toBe("off");
  expect(updates.stopLocationUpdates).not.toHaveBeenCalled();
  expect(await trackingStore.getActive()).toEqual({ loadId: LOAD_ID, userId: DRIVER.id });
  expect(await trackingStore.oldest(10)).toHaveLength(2);
});

it("the account cleaners stop the collection and wipe the queue", async () => {
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.add(LOAD_ID, points(1));
  await trackingStore.setLoadSnapshot(DRIVER.id, PHOTO_LOAD);
  await trackingStore.setReceiptRefusal("receipt_too_far");
  const cleaner = LOCAL_DATA_CLEANERS.find(({ name }) => name === "tracking-queue");

  await cleaner?.stop?.();
  await cleaner?.clear();

  expect(updates.stopLocationUpdates).toHaveBeenCalled();
  expect(await trackingStore.oldest(10)).toEqual([]);
  expect(await trackingStore.getActive()).toBeNull();
  expect(await trackingStore.getLoadSnapshot(DRIVER.id)).toBeNull();
  expect(await trackingStore.getReceiptRefusal()).toBeNull();
});

it("sends the points before the receipt, keeps it offline and drops a refused one", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  const route = `POST /driver/loads/${LOAD_ID}/receipt`;
  const photo = { takenAt: new Date().toISOString(), lat: 1, lng: 1, photoBase64: "/9j/" };
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.add(LOAD_ID, points(1));
  await trackingStore.setReceipt(LOAD_ID, photo);

  http.script(POINTS_ROUTE, "network", OK);
  await expect(uploadPending(store.api, scope)).resolves.toBe("kept");
  expect(http.callsTo(route)).toHaveLength(0);

  http.script(
    route,
    "network",
    { status: 409, body: { code: "receipt_too_far" } },
    {
      status: 200,
      body: { load: null },
    },
  );
  await expect(uploadPending(store.api, scope)).resolves.toBe("kept");
  expect(await trackingStore.getReceipt()).toEqual(photo);
  await expect(uploadPending(store.api, scope)).resolves.toBe("refused");
  expect(await trackingStore.getReceipt()).toBeNull();

  await trackingStore.setReceipt(LOAD_ID, photo);
  await expect(uploadPending(store.api, scope)).resolves.toBe("ended");
  expect(await trackingStore.getActive()).toBeNull();
  expect(await trackingStore.getReceipt()).toBeNull();
});

it("AC-23.5 keeps only the refused code and shows its existing message until a new photo is taken", async () => {
  jest.useFakeTimers();
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  const route = `POST /driver/loads/${LOAD_ID}/receipt`;
  const photo = { takenAt: new Date().toISOString(), lat: 1, lng: 1, photoBase64: "/9j/" };
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.setReceipt(LOAD_ID, photo);
  http.script(route, { status: 409, body: { code: "receipt_too_far" } }, "network");

  await expect(uploadPending(store.api, scope)).resolves.toBe("refused");
  expect(await trackingStore.getReceipt()).toBeNull();
  expect(await trackingStore.getReceiptRefusal()).toBe("receipt_too_far");

  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <AuthProvider store={store}>
        <ReceiptHarness load={PHOTO_LOAD} />
      </AuthProvider>
    </SafeAreaProvider>,
  );
  await flush();
  await flush();

  expect(screen.getByText("A foto precisa ser tirada a até 2 km do destino.")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole("button", { name: "Fotografar canhoto" }));
  await flush();
  expect(screen.getByText("Enquadre o canhoto inteiro")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Tirar foto e enviar" }));
  await flush();
  await flush();

  expect(await trackingStore.getReceiptRefusal()).toBeNull();
  expect(screen.queryByText("A foto precisa ser tirada a até 2 km do destino.")).toBeNull();
  expect(await trackingStore.getReceipt()).not.toBeNull();
});

it("AC-24.2 syncTracking after the deadline keeps sending the queue and receipt", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  const receiptRoute = `POST /driver/loads/${LOAD_ID}/receipt`;
  http.script(POINTS_ROUTE, OK);
  http.script(receiptRoute, { status: 200, body: { load: null } });
  const photo = { takenAt: new Date().toISOString(), lat: 1, lng: 1, photoBase64: "/9j/" };
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.add(LOAD_ID, points(2));
  await trackingStore.setReceipt(LOAD_ID, photo);
  const ended: DriverLoad = {
    ...PHOTO_LOAD,
    trackingEndsAt: new Date(Date.now() - 60_000).toISOString(),
  };

  await expect(syncTracking(store.api, scope, ended)).resolves.toBe("expired");
  expect(updates.startLocationUpdates).not.toHaveBeenCalled();

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(http.callsTo(POINTS_ROUTE)).toHaveLength(1);
  expect(http.callsTo(receiptRoute)).toHaveLength(1);
  expect(await trackingStore.getReceipt()).toBeNull();
  expect(await trackingStore.getActive()).toBeNull();
  expect(updates.stopLocationUpdates).toHaveBeenCalled();
});

it("AC-24.2 syncTracking after the deadline stops updates when the queue is empty and sends nothing new", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  const ended: DriverLoad = {
    ...PHOTO_LOAD,
    trackingEndsAt: new Date(Date.now() - 60_000).toISOString(),
  };

  await expect(syncTracking(store.api, scope, ended)).resolves.toBe("expired");

  expect(updates.stopLocationUpdates).toHaveBeenCalledTimes(1);
  expect(updates.startLocationUpdates).not.toHaveBeenCalled();
  expect(http.callsTo(POINTS_ROUTE)).toHaveLength(0);
  expect(http.callsTo(`POST /driver/loads/${LOAD_ID}/receipt`)).toHaveLength(0);
});

it("AC-24.2 syncTracking after the deadline with a queued receipt does not stop and calls upload", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  const receiptRoute = `POST /driver/loads/${LOAD_ID}/receipt`;
  http.script(receiptRoute, "network");
  const photo = { takenAt: new Date().toISOString(), lat: 1, lng: 1, photoBase64: "/9j/" };
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.setReceipt(LOAD_ID, photo);
  const ended: DriverLoad = {
    ...PHOTO_LOAD,
    trackingEndsAt: new Date(Date.now() - 60_000).toISOString(),
  };

  await expect(syncTracking(store.api, scope, ended)).resolves.toBe("expired");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(http.callsTo(receiptRoute)).toHaveLength(1);
  expect(updates.stopLocationUpdates).not.toHaveBeenCalled();
  expect(await trackingStore.getReceipt()).toEqual(photo);
  expect(await trackingStore.getActive()).toEqual({ loadId: LOAD_ID, userId: DRIVER.id });
});

it("AC-24.2 a stale linked answer after startTracking does not end the active tracking", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  http.script(`POST /driver/loads/${LOAD_ID}/tracking`, {
    status: 200,
    body: answer("tracking"),
  });

  const started = await startTracking(store.api, scope, LOAD_ID);
  expect(started.kind).toBe("started");
  expect(await trackingStore.getActive()).toEqual({ loadId: LOAD_ID, userId: DRIVER.id });
  jest.mocked(updates.stopLocationUpdates).mockClear();

  const staleLinked: DriverLoad = { ...PHOTO_LOAD, status: "linked", trackingEndsAt: null };
  await expect(syncTracking(store.api, scope, staleLinked)).resolves.toBe("off");

  expect(updates.stopLocationUpdates).not.toHaveBeenCalled();
  expect(await trackingStore.getActive()).toEqual({ loadId: LOAD_ID, userId: DRIVER.id });
});

it("AC-14.6 syncTracking ends tracking and wipes the queue when the API answers the load as closed", async () => {
  const { store } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  const photo = { takenAt: new Date().toISOString(), lat: 1, lng: 1, photoBase64: "/9j/" };
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.add(LOAD_ID, points(2));
  await trackingStore.setReceipt(LOAD_ID, photo);

  await expect(syncTracking(store.api, scope, null)).resolves.toBe("off");
  expect(updates.stopLocationUpdates).toHaveBeenCalled();
  expect(await trackingStore.getActive()).toBeNull();
  expect(await trackingStore.oldest(10)).toEqual([]);
  expect(await trackingStore.getReceipt()).toBeNull();
});

it("AC-21.3 stores and sends the corrected receipt time, and a retry sends the same time", async () => {
  jest.useFakeTimers();
  const phoneNow = new Date(2026, 11, 19, 14, 0, 0).getTime();
  jest.setSystemTime(phoneNow);
  // Phone 10 minutes ahead: server - phone = -10 minutes.
  recordServerTime(phoneNow - 600_000, phoneNow, phoneNow);
  const corrected = new Date(phoneNow - 600_000).toISOString();
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  const route = `POST /driver/loads/${LOAD_ID}/receipt`;
  http.script(route, "network", { status: 200, body: { load: null } });
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <AuthProvider store={store}>
        <ReceiptHarness load={PHOTO_LOAD} />
      </AuthProvider>
    </SafeAreaProvider>,
  );
  const flow = latestReceipt.current;
  if (flow === null) throw new Error("no receipt flow");

  await act(async () => {
    await flow.openCamera();
  });
  expect(latestReceipt.current?.cameraOpen).toBe(true);
  await act(async () => {
    await flow.takePhoto();
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

  expect((await trackingStore.getReceipt())?.takenAt).toBe(corrected);
  const firstAttempt = http.callsTo(route);
  expect(firstAttempt).toHaveLength(1);
  expect(JSON.parse(firstAttempt[0]?.init.body ?? "")).toMatchObject({ takenAt: corrected });

  // The offset changes before the retry: the queued receipt keeps the time first stored.
  recordServerTime(phoneNow + 240_000, phoneNow, phoneNow);
  await act(async () => {
    await flow.send();
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

  const retry = http.callsTo(route);
  expect(retry).toHaveLength(2);
  expect(JSON.parse(retry[1]?.init.body ?? "")).toMatchObject({ takenAt: corrected });
  expect(await trackingStore.getReceipt()).toBeNull();
});

it("AC-21.5 shows the wrong clock warning while tracking and hides it below 2 minutes", async () => {
  jest.useFakeTimers();
  const now = new Date(2026, 11, 19, 12, 0, 0).getTime();
  jest.setSystemTime(now);
  recordServerTime(now - 180_000, now, now);
  const warning =
    "O relógio do celular está errado. Ative data e hora automáticas nas configurações do celular.";
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  http.script("GET /driver/load", { status: 200, body: answer("tracking") });

  await renderWithAuth(store);
  await flush();
  await flush();

  expect(screen.getByText(warning)).toBeOnTheScreen();

  await act(async () => {
    const at = Date.now();
    recordServerTime(at - 30_000, at, at);
  });
  await flush();

  expect(screen.queryByText(warning)).toBeNull();
});

it("AC-21.5 uses the 119 s / 120 s boundary and warns for a positive offset too", async () => {
  jest.useFakeTimers();
  const now = new Date(2026, 11, 19, 12, 0, 0).getTime();
  jest.setSystemTime(now);
  recordServerTime(now - 119_000, now, now);
  const warning =
    "O relógio do celular está errado. Ative data e hora automáticas nas configurações do celular.";
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  http.script("GET /driver/load", { status: 200, body: answer("tracking") });

  await renderWithAuth(store);
  await flush();
  await flush();

  expect(screen.queryByText(warning)).toBeNull();

  await act(async () => {
    recordServerTime(now - 120_000, now, now);
  });
  await flush();
  expect(screen.getByText(warning)).toBeOnTheScreen();

  await act(async () => {
    recordServerTime(now + 120_000, now, now);
  });
  await flush();
  expect(screen.getByText(warning)).toBeOnTheScreen();

  await act(async () => {
    recordServerTime(now + 119_000, now, now);
  });
  await flush();
  expect(screen.queryByText(warning)).toBeNull();
});
