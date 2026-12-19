import {
  type DriverLoad,
  driverLoadSchema,
  type ReceiptRequest,
  receiptRequestSchema,
  type TrackingPoint,
} from "@rastreio/shared";
import * as SQLite from "expo-sqlite";
import {
  type ActiveTracking,
  isReceiptRefusalCode,
  type ReceiptRefusalCode,
  type TrackingStore,
} from "./tracking-types";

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
  CREATE TABLE IF NOT EXISTS receipt (id INTEGER PRIMARY KEY CHECK (id = 1), body TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS receipt_refusal (
    id INTEGER PRIMARY KEY CHECK (id = 1), code TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS load_snapshot (
    id INTEGER PRIMARY KEY CHECK (id = 1), user_id TEXT NOT NULL, body TEXT NOT NULL);
  -- Unused since part 14: kept so existing databases do not need a migration.
  CREATE TABLE IF NOT EXISTS closing (load_id TEXT PRIMARY KEY, closed_at TEXT NOT NULL);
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

/** The offline queue (sections 6.2 and 6.4): the tracked load, the unsent points and receipt. */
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
      "DELETE FROM receipt WHERE NOT EXISTS (SELECT 1 FROM active WHERE load_id = ?)",
      loadId,
    );
    await db.runAsync(
      "DELETE FROM points WHERE NOT EXISTS (SELECT 1 FROM active WHERE load_id = ?)",
      loadId,
    );
    await db.runAsync(
      "DELETE FROM receipt_refusal WHERE NOT EXISTS (SELECT 1 FROM active WHERE load_id = ?)",
      loadId,
    );
    await db.runAsync(
      "INSERT OR REPLACE INTO active (id, load_id, user_id) VALUES (1, ?, ?)",
      loadId,
      userId,
    );
  },
  async setLoadSnapshot(userId, load) {
    const db = await open();
    await db.runAsync(
      "INSERT OR REPLACE INTO load_snapshot (id, user_id, body) VALUES (1, ?, ?)",
      userId,
      JSON.stringify(load),
    );
  },
  async getLoadSnapshot(userId): Promise<DriverLoad | null> {
    const db = await open();
    const row = await db.getFirstAsync<{ user_id: string; body: string }>(
      "SELECT user_id, body FROM load_snapshot WHERE id = 1",
    );
    if (row === null || row.user_id !== userId) {
      return null;
    }
    try {
      const parsed = driverLoadSchema.safeParse(JSON.parse(row.body));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  },
  async removeLoadSnapshot() {
    const db = await open();
    await db.execAsync("DELETE FROM load_snapshot;");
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
  async count(): Promise<number> {
    const db = await open();
    const row = await db.getFirstAsync<{ total: number }>("SELECT COUNT(*) AS total FROM points");
    return row?.total ?? 0;
  },
  async remove(recordedAts) {
    const db = await open();
    const marks = recordedAts.map(() => "?").join(", ");
    await db.runAsync(`DELETE FROM points WHERE recorded_at IN (${marks})`, recordedAts);
  },
  async setReceipt(loadId, receipt) {
    const db = await open();
    const result = await db.runAsync(
      `INSERT OR REPLACE INTO receipt (id, body)
       SELECT 1, ? WHERE EXISTS (SELECT 1 FROM active WHERE load_id = ?)`,
      JSON.stringify(receipt),
      loadId,
    );
    if (result.changes === 0) {
      return false;
    }
    // A new photo replaces the reason the previous one was refused.
    await db.execAsync("DELETE FROM receipt_refusal;");
    return true;
  },
  async getReceipt(): Promise<ReceiptRequest | null> {
    const db = await open();
    const row = await db.getFirstAsync<{ body: string }>("SELECT body FROM receipt WHERE id = 1");
    return row === null ? null : receiptRequestSchema.parse(JSON.parse(row.body));
  },
  async removeReceipt() {
    const db = await open();
    await db.execAsync("DELETE FROM receipt;");
  },
  async setReceiptRefusal(code) {
    const db = await open();
    await db.runAsync("INSERT OR REPLACE INTO receipt_refusal (id, code) VALUES (1, ?)", code);
  },
  async getReceiptRefusal(): Promise<ReceiptRefusalCode | null> {
    const db = await open();
    const row = await db.getFirstAsync<{ code: string }>(
      "SELECT code FROM receipt_refusal WHERE id = 1",
    );
    return row !== null && isReceiptRefusalCode(row.code) ? row.code : null;
  },
  async removeReceiptRefusal() {
    const db = await open();
    await db.execAsync("DELETE FROM receipt_refusal;");
  },
  async clear() {
    const db = await open();
    await db.execAsync(
      "DELETE FROM active; DELETE FROM points; DELETE FROM receipt; DELETE FROM receipt_refusal; DELETE FROM load_snapshot;",
    );
  },
};
