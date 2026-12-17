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

/** Where the phone is now, for the receipt photo. Works without internet. */
export async function currentPosition(): Promise<{ lat: number; lng: number; isMocked: boolean }> {
  const { coords, mocked } = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });
  return { lat: coords.latitude, lng: coords.longitude, isMocked: mocked ?? false };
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
