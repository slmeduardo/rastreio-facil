import type { TrackingPoint } from "@rastreio/shared";
import { recordServerTime } from "@/api/server-clock";
import type { SessionStore } from "@/features/auth/session-store";
import { handleLocations } from "./handle-locations";

const DRIVER_ID = "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60";
const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";

const mockAdd = jest.fn(async (_loadId: string, _points: readonly TrackingPoint[]) => {});
const mockStopLocationUpdates = jest.fn(async () => {});
const mockUploadPending = jest.fn(async () => "sent" as const);

jest.mock("./location-updates", () => ({
  stopLocationUpdates: () => mockStopLocationUpdates(),
}));

jest.mock("./tracking-store", () => ({
  trackingStore: {
    getActive: async () => ({ loadId: LOAD_ID, userId: DRIVER_ID }),
    add: (loadId: string, points: readonly TrackingPoint[]) => mockAdd(loadId, points),
  },
}));

jest.mock("./upload-queue", () => ({
  endTracking: jest.fn(async () => {}),
  uploadPending: () => mockUploadPending(),
}));

const controller = new AbortController();
const session = {
  hydrate: async () => {},
  accountScope: () => ({ token: "A".repeat(43), signal: controller.signal, userId: DRIVER_ID }),
  getState: () => ({ status: "signedIn" }),
} as unknown as SessionStore;

beforeEach(() => {
  jest.clearAllMocks();
  recordServerTime(Date.now(), Date.now(), Date.now());
});

afterEach(() => {
  jest.useRealTimers();
});

describe("handleLocations clock correction (AC-21.4)", () => {
  it("AC-21.4 stores the corrected time for phone-clock points and keeps GPS-clock points unchanged", async () => {
    jest.useFakeTimers();
    const phoneNow = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(phoneNow);
    // Phone 10 minutes ahead: server - phone = -10 minutes.
    recordServerTime(phoneNow - 600_000, phoneNow, phoneNow);
    const coords = { latitude: -23.9, longitude: -46.3, accuracy: 12 };

    await handleLocations(session, [{ timestamp: phoneNow + 5_000, coords }]);
    await handleLocations(session, [{ timestamp: phoneNow - 600_000 + 8_000, coords }]);

    expect(mockAdd.mock.calls).toEqual([
      [
        LOAD_ID,
        [
          {
            recordedAt: new Date(phoneNow - 600_000 + 5_000).toISOString(),
            lat: -23.9,
            lng: -46.3,
            accuracyMeters: 12,
            isMocked: false,
          },
        ],
      ],
      [
        LOAD_ID,
        [
          {
            recordedAt: new Date(phoneNow - 600_000 + 8_000).toISOString(),
            lat: -23.9,
            lng: -46.3,
            accuracyMeters: 12,
            isMocked: false,
          },
        ],
      ],
    ]);
    expect(mockUploadPending).toHaveBeenCalledTimes(1);
  });

  it("AC-21.4 classifies each delivery by its newest point", async () => {
    jest.useFakeTimers();
    const phoneNow = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(phoneNow);
    const coords = { latitude: -23.9, longitude: -46.3, accuracy: 12 };

    // Phone 10 minutes ahead: old and fresh phone-clock points in one batch are both corrected.
    recordServerTime(phoneNow - 600_000, phoneNow, phoneNow);
    await handleLocations(session, [
      { timestamp: phoneNow - 360_000, coords },
      { timestamp: phoneNow - 1_000, coords },
    ]);
    expect(mockAdd.mock.calls[0]?.[1]).toEqual([
      {
        recordedAt: new Date(phoneNow - 960_000).toISOString(),
        lat: -23.9,
        lng: -46.3,
        accuracyMeters: 12,
        isMocked: false,
      },
      {
        recordedAt: new Date(phoneNow - 601_000).toISOString(),
        lat: -23.9,
        lng: -46.3,
        accuracyMeters: 12,
        isMocked: false,
      },
    ]);

    // Phone 20 minutes behind: old and fresh GPS-time points in one batch stay unchanged.
    mockAdd.mockClear();
    recordServerTime(phoneNow + 1_200_000, phoneNow, phoneNow);
    const freshGps = phoneNow + 1_200_000;
    const oldGps = freshGps - 12 * 60_000;
    await handleLocations(session, [
      { timestamp: oldGps, coords },
      { timestamp: freshGps, coords },
    ]);
    expect(mockAdd.mock.calls[0]?.[1]).toEqual([
      {
        recordedAt: new Date(oldGps).toISOString(),
        lat: -23.9,
        lng: -46.3,
        accuracyMeters: 12,
        isMocked: false,
      },
      {
        recordedAt: new Date(freshGps).toISOString(),
        lat: -23.9,
        lng: -46.3,
        accuracyMeters: 12,
        isMocked: false,
      },
    ]);
  });
});
