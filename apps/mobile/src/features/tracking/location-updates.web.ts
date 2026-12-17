/** The web never collects location. */
export const requestLocationPermission = async (): Promise<boolean> => false;
export const hasLocationPermission = async (): Promise<boolean> => false;
export const startLocationUpdates = async (): Promise<void> => {};
export const stopLocationUpdates = async (): Promise<void> => {};
