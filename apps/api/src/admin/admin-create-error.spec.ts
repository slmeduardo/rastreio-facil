import { describe, expect, it } from "vitest";
import { AdminCreateError, describeAdminCreateError } from "./admin-create-error.js";

describe("describeAdminCreateError", () => {
  it("keeps the validation message of AdminCreateError", () => {
    expect(describeAdminCreateError(new AdminCreateError("DATABASE_URL is required"))).toBe(
      "DATABASE_URL is required",
    );
  });

  it("prints only allowlisted metadata for raw errors, never the message or params", () => {
    const secretEmail = "suporte@example.com";
    const passwordHash = "$argon2id$v=19$m=19456,t=2,p=1$segredo";
    const error = new Error(
      `insert into admins values ($1, $2) failed; params: ${secretEmail} ${passwordHash}`,
    );
    const message = describeAdminCreateError(error);

    expect(message).toContain("name=Error");
    expect(message).not.toContain(secretEmail);
    expect(message).not.toContain(passwordHash);
    expect(message).not.toContain("params");
    expect(message).not.toContain("insert into admins");
  });
});
