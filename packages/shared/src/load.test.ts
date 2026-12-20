import { describe, expect, it } from "vitest";
import {
  driverActiveLoadSchema,
  driverLoadPreviewSchema,
  driverLoadResultSchema,
  driverLoadSchema,
} from "./load.ts";

const PLACE = { address: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 };
const DROPOFF = { address: "Porto de Santos", lat: -23.9, lng: -46.3 };
const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";

const LOAD = {
  id: LOAD_ID,
  status: "tracking" as const,
  name: null,
  pickup: PLACE,
  dropoff: DROPOFF,
  rewardCents: 700,
  addressChanges: [
    {
      field: "dropoff" as const,
      from: PLACE,
      to: DROPOFF,
      at: "2026-12-19T12:00:00.000Z",
    },
  ],
  trackingEndsAt: "2026-12-23T12:00:00.000Z",
};

const RESULT = {
  loadId: LOAD_ID,
  outcome: "completed" as const,
  endedAt: "2026-12-19T13:00:00.000Z",
  availableAt: "2026-12-26T13:00:00.000Z",
  closedBy: "receipt" as const,
  rewardCents: 700,
  dropoffAddress: DROPOFF.address,
};

const PREVIEW = {
  pickup: PLACE,
  dropoff: DROPOFF,
  distanceMeters: 5805,
  rewardCents: 700,
  name: null,
};

describe("AC-23.7 — App antigo aceita campo novo", () => {
  it("AC-23.7 ignores unknown fields in the driver responses and their nested objects", () => {
    expect(
      driverLoadSchema.parse({
        ...LOAD,
        newField: "from a newer API",
        pickup: { ...PLACE, newPlaceField: 1 },
        addressChanges: [{ ...LOAD.addressChanges[0], newChangeField: true }],
      }),
    ).toEqual(LOAD);

    expect(
      driverActiveLoadSchema.parse({
        ...{ load: LOAD, lastResult: RESULT },
        newTopField: "ignored",
      }),
    ).toEqual({ load: LOAD, lastResult: RESULT });

    expect(driverLoadResultSchema.parse({ ...RESULT, newResultField: "ignored" })).toEqual(RESULT);
    expect(driverLoadPreviewSchema.parse({ ...PREVIEW, newPreviewField: 42 })).toEqual(PREVIEW);
  });
});
