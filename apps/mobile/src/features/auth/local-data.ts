import { stopLocationUpdates } from "@/features/tracking/location-updates";
import { trackingStore } from "@/features/tracking/tracking-store";
import { accountOwner, deviceSession } from "./session-storage";

export type CleanupScope = "credential" | "account";

export type LocalDataCleaner = {
  name: string;
  /**
   * `"credential"`: cleared on every session end (a `401` included). `"account"`: only on logout,
   * account deletion or sign-in of another `user.id`; survives a `401` so the same account resumes
   * its pending work (rule 10).
   */
  scope: CleanupScope;
  /** Stops whoever keeps writing (background location task). Runs before any `clear`. */
  stop?: () => Promise<void>;
  clear: () => Promise<void>;
};

/**
 * Everything of the account kept on the device (STACK.md, "Aparelho" in the deletion inventory).
 * Static on purpose: every plan that stores account data on the device adds its line here, with a
 * scope (and `stop` if it collects in the background), and in local-data-coverage.test.ts.
 */
export const LOCAL_DATA_CLEANERS: readonly LocalDataCleaner[] = [
  { name: "session", scope: "credential", clear: () => deviceSession.clear() },
  { name: "account-owner", scope: "account", clear: () => accountOwner.clear() },
  // Nobody signed in, nothing collected: the queue stays for the same account after a `401`.
  { name: "tracking-task", scope: "credential", stop: stopLocationUpdates, clear: async () => {} },
  {
    name: "tracking-queue",
    scope: "account",
    stop: stopLocationUpdates,
    clear: () => trackingStore.clear(),
  },
  // 0028: { name: "receipt-photos", scope: "account", clear: ... }
];

/**
 * Stops, then clears, the local data of the scope (`"account"` also runs the `"credential"`
 * cleaners). Never rejects: whoever signs out cannot get stuck. Returns the names that failed.
 */
export async function clearLocalUserData(options: {
  scope: CleanupScope;
  cleaners?: readonly LocalDataCleaner[];
}): Promise<{ failed: string[] }> {
  const all = options.cleaners ?? LOCAL_DATA_CLEANERS;
  const cleaners =
    options.scope === "account" ? all : all.filter((cleaner) => cleaner.scope === "credential");
  const failed = new Set<string>();

  // `then` turns a synchronous throw into a rejection, so one cleaner never stops the others.
  const stops = await Promise.allSettled(
    cleaners.map((cleaner) => Promise.resolve().then(() => cleaner.stop?.())),
  );
  const clears = await Promise.allSettled(
    cleaners.map((cleaner) => Promise.resolve().then(() => cleaner.clear())),
  );
  cleaners.forEach((cleaner, index) => {
    if (stops[index]?.status === "rejected" || clears[index]?.status === "rejected") {
      failed.add(cleaner.name);
    }
  });

  for (const name of failed) {
    // Only the name: the error may carry a file path or the stored value.
    console.warn(`local data cleanup failed: ${name}`);
  }
  return { failed: [...failed] };
}
