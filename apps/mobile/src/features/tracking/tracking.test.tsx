import type { DriverActiveLoad, TrackingPoint } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { LOCAL_DATA_CLEANERS } from "@/features/auth/local-data";
import {
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
} from "@/test/render-with-auth";
import * as updates from "./location-updates";
import { trackingStore } from "./tracking-store";
import { uploadPending, uploadQueue } from "./upload-queue";

jest.mock("./location-updates", () => ({
  requestLocationPermission: jest.fn(async () => true),
  hasLocationPermission: jest.fn(async () => true),
  startLocationUpdates: jest.fn(async () => {}),
  stopLocationUpdates: jest.fn(async () => {}),
}));

jest.mock("./tracking-store", () => {
  let active: unknown = null;
  let points: { recordedAt: string }[] = [];
  let receipt: unknown = null;
  let closedAt: string | null = null;
  return {
    trackingStore: {
      getActive: async () => active,
      setActive: async (next: unknown) => {
        active = next;
        points = [];
      },
      add: async (_loadId: string, added: { recordedAt: string }[]) => {
        points.push(...added);
      },
      oldest: async (limit: number) => points.slice(0, limit),
      remove: async (times: string[]) => {
        points = points.filter((point) => !times.includes(point.recordedAt));
      },
      setReceipt: async (_loadId: string, next: unknown) => {
        receipt = next;
      },
      getReceipt: async () => receipt,
      removeReceipt: async () => {
        receipt = null;
      },
      setClosed: async (_loadId: string, at: string) => {
        closedAt = at;
        points = points.filter((point) => point.recordedAt <= at);
      },
      getClosedAt: async () => closedAt,
      clear: async () => {
        closedAt = null;
        receipt = null;
        active = null;
        points = [];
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
  },
});
const points = (count: number): TrackingPoint[] =>
  Array.from({ length: count }, (_, i) => ({
    recordedAt: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString(),
    lat: 1,
    lng: 2,
  }));
const OK = { status: 200, body: { accepted: 1, ignored: 0 } };

beforeEach(async () => {
  jest.clearAllMocks();
  await trackingStore.clear();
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

it("stops and wipes when the load is no longer tracked", async () => {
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
});

it("the account cleaners stop the collection and wipe the queue", async () => {
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.add(LOAD_ID, points(1));
  const cleaner = LOCAL_DATA_CLEANERS.find(({ name }) => name === "tracking-queue");

  await cleaner?.stop?.();
  await cleaner?.clear();

  expect(updates.stopLocationUpdates).toHaveBeenCalled();
  expect(await trackingStore.oldest(10)).toEqual([]);
  expect(await trackingStore.getActive()).toBeNull();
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

it("after the shipper's close, stops, sends what is queued and only then confirms", async () => {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  await store.hydrate();
  const scope = store.accountScope();
  if (scope === null) throw new Error("no scope");
  const route = `POST /driver/loads/${LOAD_ID}/sync-complete`;
  const closedAt = new Date(Date.UTC(2026, 0, 1)).toISOString();
  await trackingStore.setActive({ loadId: LOAD_ID, userId: DRIVER.id });
  await trackingStore.add(LOAD_ID, points(2));
  http.script(POINTS_ROUTE, {
    status: 200,
    body: { accepted: 1, ignored: 1, shipperClosedAt: closedAt },
  });
  http.script(route, "network", { status: 200, body: { load: null } });

  await expect(uploadPending(store.api, scope)).resolves.toBe("kept");
  expect(updates.stopLocationUpdates).toHaveBeenCalled();
  expect(await trackingStore.getClosedAt()).toBe(closedAt);
  expect(await trackingStore.getActive()).not.toBeNull();

  await expect(uploadPending(store.api, scope)).resolves.toBe("ended");
  expect(http.callsTo(route)).toHaveLength(2);
  expect(await trackingStore.getActive()).toBeNull();
});
