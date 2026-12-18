/** The web never collects location. */
export const requestLocationPermission = async (): Promise<boolean> => false;
export const hasLocationPermission = async (): Promise<boolean> => false;
export const startLocationUpdates = async (): Promise<void> => {};
export const stopLocationUpdates = async (): Promise<void> => {};

/** The web never collects location. */
export async function currentPosition(): Promise<{ lat: number; lng: number; isMocked: boolean }> {
  throw new Error("Location is not available on the web");
}
