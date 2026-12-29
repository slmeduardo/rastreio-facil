import { describe, expect, it } from "vitest";
import { loadTimeline, type TimelineCode, type TimelineLoad } from "./load-timeline.js";

const MIN = 60_000;
const BASE = Date.UTC(2026, 0, 1, 10, 0, 0);
const at = (minutes: number) => new Date(BASE + minutes * MIN);
const iso = (minutes: number) => at(minutes).toISOString();

const emptyLoad: TimelineLoad = {
  createdAt: at(0),
  paidAt: null,
  trackingStartedAt: null,
  shipperClosedAt: null,
  closedAt: null,
};

const code = (
  createdMinutes: number,
  usedMinutes: number | null = null,
  revokedMinutes: number | null = null,
): TimelineCode => ({
  createdAt: at(createdMinutes),
  usedAt: usedMinutes === null ? null : at(usedMinutes),
  revokedAt: revokedMinutes === null ? null : at(revokedMinutes),
});

describe("loadTimeline (rules 5.1 to 6.4)", () => {
  it("returns the events that happened from oldest to newest", () => {
    const timeline = loadTimeline({
      load: {
        createdAt: at(0),
        paidAt: at(1),
        trackingStartedAt: at(5),
        shipperClosedAt: at(6),
        closedAt: at(8),
      },
      codes: [code(1, 2)],
      receiptTakenAt: at(7),
    });

    expect(timeline).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "paid", at: iso(1) },
      { kind: "driver_linked", at: iso(2) },
      { kind: "tracking_started", at: iso(5) },
      { kind: "shipper_closed", at: iso(6) },
      { kind: "receipt_sent", at: iso(7) },
      { kind: "closed", at: iso(8) },
    ]);
  });

  it("leaves out what did not happen", () => {
    expect(loadTimeline({ load: emptyLoad, codes: [] })).toEqual([{ kind: "created", at: iso(0) }]);
    expect(
      loadTimeline({
        load: { ...emptyLoad, paidAt: at(1) },
        codes: [code(1)],
      }),
    ).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "paid", at: iso(1) },
    ]);
  });

  it("shows both links and the release at the newer code when there is a swap", () => {
    const timeline = loadTimeline({
      load: { ...emptyLoad, paidAt: at(1) },
      codes: [code(1, 2), code(3, 4)],
    });

    expect(timeline).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "paid", at: iso(1) },
      { kind: "driver_linked", at: iso(2) },
      { kind: "driver_released", at: iso(3) },
      { kind: "driver_linked", at: iso(4) },
    ]);
  });

  it("releases a used code even when the newer one was never used", () => {
    const timeline = loadTimeline({
      load: { ...emptyLoad, paidAt: at(1) },
      codes: [code(1, 2), code(3)],
    });

    expect(timeline.map(({ kind }) => kind)).toEqual([
      "created",
      "paid",
      "driver_linked",
      "driver_released",
    ]);
    expect(timeline.at(-1)).toEqual({ kind: "driver_released", at: iso(3) });
  });

  it("shows the second driver giving up even with no newer code (rule 5.6)", () => {
    const timeline = loadTimeline({
      load: { ...emptyLoad, paidAt: at(1) },
      codes: [code(1, 2, 3), code(3, 4, 6)],
    });

    expect(timeline).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "paid", at: iso(1) },
      { kind: "driver_linked", at: iso(2) },
      { kind: "driver_released", at: iso(3) },
      { kind: "driver_linked", at: iso(4) },
      { kind: "driver_released", at: iso(6) },
    ]);
  });

  it("releases the driver at revokedAt instead of the newer code, only once", () => {
    const timeline = loadTimeline({
      load: { ...emptyLoad, paidAt: at(1) },
      codes: [code(1, 2, 3), code(5)],
    });

    expect(timeline).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "paid", at: iso(1) },
      { kind: "driver_linked", at: iso(2) },
      { kind: "driver_released", at: iso(3) },
    ]);
  });

  it("legacy rows without revokedAt keep the old release at the newer code", () => {
    const timeline = loadTimeline({
      load: { ...emptyLoad, paidAt: at(1) },
      codes: [code(1, 2), code(3, 4)],
    });

    expect(timeline.filter(({ kind }) => kind === "driver_released")).toEqual([
      { kind: "driver_released", at: iso(3) },
    ]);
  });

  it("shows a support outcome correction after the close", () => {
    const timeline = loadTimeline({
      load: { ...emptyLoad, closedAt: at(8) },
      codes: [],
      outcomeCorrectedAt: at(20),
    });

    expect(timeline).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "closed", at: iso(8) },
      { kind: "outcome_corrected", at: iso(20) },
    ]);
  });

  it("emits one address_edited event per correction request at its time", () => {
    const timeline = loadTimeline({
      load: { ...emptyLoad, paidAt: at(1) },
      codes: [code(1, 2)],
      addressEdits: [{ createdAt: at(3) }, { createdAt: at(3) }, { createdAt: at(4) }],
    });

    expect(timeline).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "paid", at: iso(1) },
      { kind: "driver_linked", at: iso(2) },
      { kind: "address_edited", at: iso(3) },
      { kind: "address_edited", at: iso(4) },
    ]);
  });

  it("keeps the fixed order on ties", () => {
    const timeline = loadTimeline({
      load: {
        createdAt: at(0),
        paidAt: at(0),
        trackingStartedAt: at(0),
        shipperClosedAt: at(0),
        closedAt: at(0),
      },
      codes: [code(0, 0), code(0, 0)],
      addressEdits: [{ createdAt: at(0) }],
      receiptTakenAt: at(0),
    });

    expect(timeline.map(({ kind }) => kind)).toEqual([
      "created",
      "paid",
      "driver_linked",
      "driver_linked",
      "driver_released",
      "address_edited",
      "tracking_started",
      "shipper_closed",
      "receipt_sent",
      "closed",
    ]);
  });

  it("shows a close by the shipper only as the closed event", () => {
    const timeline = loadTimeline({
      load: {
        ...emptyLoad,
        paidAt: at(1),
        trackingStartedAt: at(5),
        closedAt: at(8),
      },
      codes: [],
    });

    expect(timeline).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "paid", at: iso(1) },
      { kind: "tracking_started", at: iso(5) },
      { kind: "closed", at: iso(8) },
    ]);
  });

  it("does not mark shipper_closed for a load closed by receipt", () => {
    const timeline = loadTimeline({
      load: {
        ...emptyLoad,
        trackingStartedAt: at(5),
        closedAt: at(8),
      },
      codes: [],
      receiptTakenAt: at(8),
    });

    expect(timeline).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "tracking_started", at: iso(5) },
      { kind: "receipt_sent", at: iso(8) },
      { kind: "closed", at: iso(8) },
    ]);
  });
});
