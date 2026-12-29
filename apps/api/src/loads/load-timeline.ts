import { LOAD_TIMELINE_EVENT_KINDS, type LoadTimelineEvent } from "@rastreio/shared";

/** The load columns the timeline is built from. */
export interface TimelineLoad {
  createdAt: Date;
  paidAt: Date | null;
  trackingStartedAt: Date | null;
  shipperClosedAt: Date | null;
  closedAt: Date | null;
}

/** One `load_codes` row of the load: the newer code after a used one is a driver swap (rule 5.6). */
export interface TimelineCode {
  createdAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
}

/** One `load_address_edits` row; rows of the same correction share `createdAt`. */
export interface TimelineAddressEdit {
  createdAt: Date;
}

const KIND_ORDER = new Map<LoadTimelineEvent["kind"], number>(
  LOAD_TIMELINE_EVENT_KINDS.map((kind, index) => [kind, index]),
);

/**
 * Events of a load, oldest first; ties keep the order of `LOAD_TIMELINE_EVENT_KINDS`.
 * Only events that happened appear (rules 5.1 to 6.4).
 */
export function loadTimeline(input: {
  load: TimelineLoad;
  codes: readonly TimelineCode[];
  addressEdits?: readonly TimelineAddressEdit[];
  receiptTakenAt?: Date | null;
  outcomeCorrectedAt?: Date | null;
}): LoadTimelineEvent[] {
  const {
    load,
    codes,
    addressEdits = [],
    receiptTakenAt = null,
    outcomeCorrectedAt = null,
  } = input;
  const events: { event: LoadTimelineEvent; at: number }[] = [];
  const add = (kind: LoadTimelineEvent["kind"], at: Date | null) => {
    if (at === null) return;
    events.push({ event: { kind, at: at.toISOString() }, at: at.getTime() });
  };

  add("created", load.createdAt);
  add("paid", load.paidAt);

  const orderedCodes = [...codes].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const code of orderedCodes) add("driver_linked", code.usedAt);
  for (const [index, code] of orderedCodes.entries()) {
    if (code.usedAt === null) continue;
    if (code.revokedAt !== null) {
      add("driver_released", code.revokedAt);
      continue;
    }
    const next = orderedCodes[index + 1];
    if (next) add("driver_released", next.createdAt);
  }

  // One event per correction request: both rows of a request share created_at.
  const editTimes = [...new Set(addressEdits.map(({ createdAt }) => createdAt.getTime()))].sort(
    (a, b) => a - b,
  );
  for (const time of editTimes) add("address_edited", new Date(time));

  add("tracking_started", load.trackingStartedAt);
  // Only loads closed by the old pending rule: since part 14 the "closed" event is the shipper's close.
  add("shipper_closed", load.shipperClosedAt);
  add("receipt_sent", receiptTakenAt);
  add("closed", load.closedAt);
  add("outcome_corrected", outcomeCorrectedAt);

  return events
    .sort(
      (a, b) =>
        a.at - b.at || (KIND_ORDER.get(a.event.kind) ?? 0) - (KIND_ORDER.get(b.event.kind) ?? 0),
    )
    .map(({ event }) => event);
}
