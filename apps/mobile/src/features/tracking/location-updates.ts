import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";

export const LOCATION_TASK = "rastreio-location";

// Cadence of the points `[A CONFIRMAR]`; the economy mode and heartbeat of section 6.2 come later.
const OPTIONS: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.Balanced,
  timeInterval: 60_000,
  distanceInterval: 50,
  activityType: Location.ActivityType.AutomotiveNavigation,
  pausesUpdatesAutomatically: false,
  showsBackgroundLocationIndicator: true,
  foregroundService: {
    notificationTitle: "Rastreio em andamento",
    notificationBody: "Sua localização é enviada ao embarcador desta carga.",
  },
};

/** Asks for "while in use", then "all the time". Reading no position. */
export async function requestLocationPermission(): Promise<boolean> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) {
    return false;
  }
  return (await Location.requestBackgroundPermissionsAsync()).granted;
}

export async function hasLocationPermission(): Promise<boolean> {
  return (await Location.getBackgroundPermissionsAsync()).granted;
}

/** Asks only for "while in use": the receipt photo needs no background tracking. */
export async function requestForegroundLocationPermission(): Promise<boolean> {
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

/** The receipt photo waits at most this long for a fresh GPS fix before using the last known one. */
const POSITION_TIMEOUT_MS = 20_000;
/** Older last known positions are not good enough for the receipt. */
const LAST_KNOWN_MAX_AGE_MS = 600_000;

function toPosition(
  location: Location.LocationObject,
  isLastKnown: boolean,
): {
  lat: number;
  lng: number;
  isMocked: boolean;
  timestamp: number;
  isLastKnown: boolean;
} {
  return {
    lat: location.coords.latitude,
    lng: location.coords.longitude,
    isMocked: location.mocked ?? false,
    timestamp: location.timestamp,
    isLastKnown,
  };
}

function withTimeout<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("location request aborted"));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("location request timed out"));
    }, POSITION_TIMEOUT_MS);
    const onAbort = () => {
      cleanup();
      reject(new Error("location request aborted"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        cleanup();
        reject(error);
      },
    );
  });
}

/**
 * Where the phone is now, for the receipt photo. Works without internet: waits up to 20 s for a
 * fresh fix and falls back to the last known position if it is at most 10 min old.
 */
export async function currentPosition(signal?: AbortSignal): Promise<{
  lat: number;
  lng: number;
  isMocked: boolean;
  timestamp: number;
  isLastKnown: boolean;
}> {
  if (signal?.aborted) {
    throw new Error("location request aborted");
  }
  try {
    const fresh = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      signal,
    );
    return toPosition(fresh, false);
  } catch {
    if (signal?.aborted) {
      throw new Error("location request aborted");
    }
    const last = await Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS });
    if (last === null) {
      throw new Error("no location available");
    }
    return toPosition(last, true);
  }
}

export async function startLocationUpdates(): Promise<void> {
  if (!(await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK))) {
    await Location.startLocationUpdatesAsync(LOCATION_TASK, OPTIONS);
  }
}

export async function stopLocationUpdates(): Promise<void> {
  // Without the task manager nothing can be running; failing here would block a sign-in.
  if (
    (await TaskManager.isAvailableAsync()) &&
    (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK))
  ) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }
}
