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
  closedBy: null,
};

const code = (createdMinutes: number, usedMinutes: number | null = null): TimelineCode => ({
  createdAt: at(createdMinutes),
  usedAt: usedMinutes === null ? null : at(usedMinutes),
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
        closedBy: null,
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

  it("keeps the fixed order on ties", () => {
    const timeline = loadTimeline({
      load: {
        createdAt: at(0),
        paidAt: at(0),
        trackingStartedAt: at(0),
        shipperClosedAt: at(0),
        closedAt: at(0),
        closedBy: null,
      },
      codes: [code(0, 0), code(0, 0)],
      receiptTakenAt: at(0),
    });

    expect(timeline.map(({ kind }) => kind)).toEqual([
      "created",
      "paid",
      "driver_linked",
      "driver_linked",
      "driver_released",
      "tracking_started",
      "shipper_closed",
      "receipt_sent",
      "closed",
    ]);
  });

  it("marks the shipper's close at closed_at when closed_by is shipper", () => {
    const timeline = loadTimeline({
      load: {
        ...emptyLoad,
        paidAt: at(1),
        trackingStartedAt: at(5),
        closedAt: at(8),
        closedBy: "shipper",
      },
      codes: [],
    });

    expect(timeline).toEqual([
      { kind: "created", at: iso(0) },
      { kind: "paid", at: iso(1) },
      { kind: "tracking_started", at: iso(5) },
      { kind: "shipper_closed", at: iso(8) },
      { kind: "closed", at: iso(8) },
    ]);
  });

  it("does not mark shipper_closed for a load closed by receipt", () => {
    const timeline = loadTimeline({
      load: {
        ...emptyLoad,
        trackingStartedAt: at(5),
        closedAt: at(8),
        closedBy: "receipt",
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
