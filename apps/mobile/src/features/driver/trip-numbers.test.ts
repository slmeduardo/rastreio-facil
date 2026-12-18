import { tripNumbers } from "@/features/driver/trip-numbers";

const DROPOFF = { lat: 0, lng: 0 };
const AT = new Date(2026, 11, 18, 14, 32, 0).toISOString();

describe("AC-05.6 — Números da viagem", () => {
  it("AC-05.6 shows the remaining distance below 10 km with one decimal and a comma", () => {
    const numbers = tripNumbers({
      position: { lat: 0.02878, lng: 0, at: AT },
      dropoff: DROPOFF,
      queued: 38,
    });

    expect(numbers.remaining).toBe("3,2 km");
    expect(numbers.positionAt).toBe("14:32");
    expect(numbers.queued).toBe("38");
  });

  it("AC-05.6 shows the remaining distance from 10 km up as an integer with a thousands separator", () => {
    const hundreds = tripNumbers({
      position: { lat: 1.367, lng: 0, at: AT },
      dropoff: DROPOFF,
      queued: 38,
    });
    const thousands = tripNumbers({
      position: { lat: 10.8278, lng: 0, at: AT },
      dropoff: DROPOFF,
      queued: 38,
    });

    expect(hundreds.remaining).toBe("152 km");
    expect(thousands.remaining).toBe("1.204 km");
  });

  it("AC-05.6 leaves remaining and positionAt null without a position and keeps the queued count", () => {
    const numbers = tripNumbers({ position: null, dropoff: DROPOFF, queued: 38 });

    expect(numbers.remaining).toBeNull();
    expect(numbers.positionAt).toBeNull();
    expect(numbers.queued).toBe("38");
  });
});
