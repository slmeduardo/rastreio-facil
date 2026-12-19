import { describe, expect, it } from "vitest";
import {
  formatMigrationError,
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

describe("formatMigrationError (AC-16.1)", () => {
  it("prints the drizzle wrapper and the driver cause message and code (AC-16.1)", () => {
    const cause = Object.assign(new Error('relation "users" does not exist'), {
      code: "42P01",
    });
    const error = new Error("Failed query: select * from users", { cause });

    const formatted = formatMigrationError(error);

    expect(formatted).toContain("Failed query: select * from users");
    expect(formatted).toContain('relation "users" does not exist');
    expect(formatted).toContain("code 42P01");
  });

  it("never prints a database URL or its password (AC-16.1)", () => {
    const cause = Object.assign(
      new Error(
        "could not connect to postgres://owner:super-secret-password@db.example.com:5432/app: refused",
      ),
      { code: "ECONNREFUSED" },
    );
    const error = new Error(
      "Failed query: connect postgresql://owner:another-secret@db.example.com/app",
      { cause },
    );

    const formatted = formatMigrationError(error);

    expect(formatted).toContain("code ECONNREFUSED");
    expect(formatted).not.toContain("super-secret-password");
    expect(formatted).not.toContain("another-secret");
    expect(formatted).not.toContain("postgres://owner");
    expect(formatted).toContain("postgres://[redacted]");
  });

  it("handles an unknown error without a cause (AC-16.1)", () => {
    expect(formatMigrationError("boom")).toBe("unknown error");
    expect(formatMigrationError(new Error("plain failure"))).toBe("plain failure");
  });
});
