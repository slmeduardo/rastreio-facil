import { distanceMeters } from "@rastreio/shared";

export type TripNumbersInput = {
  position: { lat: number; lng: number; at: string } | null;
  dropoff: { lat: number; lng: number };
  queued: number;
};

export type TripNumbers = {
  remaining: string | null;
  positionAt: string | null;
  queued: string;
};

const ONE_DECIMAL = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const WHOLE = new Intl.NumberFormat("pt-BR");

function formatRemaining(meters: number): string {
  if (meters < 10_000) {
    return `${ONE_DECIMAL.format(meters / 1000)} km`;
  }
  return `${WHOLE.format(Math.round(meters / 1000))} km`;
}

function formatLocalTime(iso: string): string {
  const at = new Date(iso);
  const hh = String(at.getHours()).padStart(2, "0");
  const mm = String(at.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/** The trip's numbers from the phone: straight-line km left, position time and queued points. */
export function tripNumbers({ position, dropoff, queued }: TripNumbersInput): TripNumbers {
  if (position === null) {
    return { remaining: null, positionAt: null, queued: String(queued) };
  }
  return {
    remaining: formatRemaining(distanceMeters(position, dropoff)),
    positionAt: formatLocalTime(position.at),
    queued: String(queued),
  };
}
