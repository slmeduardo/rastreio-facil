import { describe, expect, it } from "vitest";
import {
  MIGRATION_DATABASE_URL_INVALID,
  MIGRATION_DATABASE_URL_REQUIRED,
  readMigrationDatabaseUrl,
} from "./migrate.js";

describe("readMigrationDatabaseUrl (AC-16.1)", () => {
  it("accepts postgres:// and postgresql:// URLs", () => {
    expect(readMigrationDatabaseUrl("postgres://owner:secret@db.example.com:5432/app")).toBe(
      "postgres://owner:secret@db.example.com:5432/app",
    );
    expect(readMigrationDatabaseUrl("postgresql://owner@localhost/app")).toBe(
      "postgresql://owner@localhost/app",
    );
  });

  it("requires the variable, without echoing a value", () => {
    for (const missing of [undefined, "", "   "]) {
      expect(() => readMigrationDatabaseUrl(missing)).toThrow(MIGRATION_DATABASE_URL_REQUIRED);
    }
  });

  it("refuses a non-postgres URL without echoing it", () => {
    for (const invalid of ["not a url", "mysql://user:topsecret@host/app", "http://host/app"]) {
      let message = "";
      try {
        readMigrationDatabaseUrl(invalid);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toBe(MIGRATION_DATABASE_URL_INVALID);
      expect(message).not.toContain("topsecret");
      expect(message).not.toContain(invalid);
    }
  });
});
