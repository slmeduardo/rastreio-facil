import type { TrackingPoint } from "@rastreio/shared";
import * as SQLite from "expo-sqlite";
import type { ActiveTracking, TrackingStore } from "./tracking-types";

type PointRow = {
  recorded_at: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  mocked: number;
};

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA secure_delete = ON;
  CREATE TABLE IF NOT EXISTS active (
    id INTEGER PRIMARY KEY CHECK (id = 1), load_id TEXT NOT NULL, user_id TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS points (
    recorded_at TEXT PRIMARY KEY, lat REAL NOT NULL, lng REAL NOT NULL,
    accuracy REAL, mocked INTEGER NOT NULL);
`;

let opening: Promise<SQLite.SQLiteDatabase> | null = null;

function open(): Promise<SQLite.SQLiteDatabase> {
  opening ??= SQLite.openDatabaseAsync("tracking.db")
    .then(async (db) => {
      await db.execAsync(SCHEMA);
      return db;
    })
    .catch((error: unknown) => {
      opening = null; // the next call tries again
      throw error;
    });
  return opening;
}

/** The offline queue (section 6.2): what is being tracked on this device and the unsent points. */
export const trackingStore: TrackingStore = {
  async getActive(): Promise<ActiveTracking | null> {
    const db = await open();
    const row = await db.getFirstAsync<{ load_id: string; user_id: string }>(
      "SELECT load_id, user_id FROM active WHERE id = 1",
    );
    return row === null ? null : { loadId: row.load_id, userId: row.user_id };
  },
  async setActive({ loadId, userId }) {
    const db = await open();
    await db.runAsync(
      "DELETE FROM points WHERE NOT EXISTS (SELECT 1 FROM active WHERE load_id = ?)",
      loadId,
    );
    await db.runAsync(
      "INSERT OR REPLACE INTO active (id, load_id, user_id) VALUES (1, ?, ?)",
      loadId,
      userId,
    );
  },
  async add(loadId, points) {
    const db = await open();
    for (const point of points) {
      // One statement: a point arriving after the wipe is never written.
      await db.runAsync(
        `INSERT OR IGNORE INTO points (recorded_at, lat, lng, accuracy, mocked)
         SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM active WHERE load_id = ?)`,
        point.recordedAt,
        point.lat,
        point.lng,
        point.accuracyMeters ?? null,
        point.isMocked ? 1 : 0,
        loadId,
      );
    }
  },
  async oldest(limit): Promise<TrackingPoint[]> {
    const db = await open();
    const rows = await db.getAllAsync<PointRow>(
      "SELECT * FROM points ORDER BY recorded_at LIMIT ?",
      limit,
    );
    return rows.map((row) => ({
      recordedAt: row.recorded_at,
      lat: row.lat,
      lng: row.lng,
      accuracyMeters: row.accuracy,
      isMocked: row.mocked === 1,
    }));
  },
  async remove(recordedAts) {
    const db = await open();
    const marks = recordedAts.map(() => "?").join(", ");
    await db.runAsync(`DELETE FROM points WHERE recorded_at IN (${marks})`, recordedAts);
  },
  async clear() {
    const db = await open();
    await db.execAsync("DELETE FROM active; DELETE FROM points;");
  },
};
