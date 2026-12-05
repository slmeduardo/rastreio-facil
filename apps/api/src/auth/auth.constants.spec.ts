import { ACCOUNT_DELETION_BLOCKING_STATUSES } from "@rastreio/shared";
import { describe, expect, it } from "vitest";
import { loads } from "../db/schema.js";
import {
  ACTIVE_LOAD_STATUSES_BY_ROLE,
  EMAIL_TOKEN_MAX_VALID,
  THROTTLE_RULES,
} from "./auth.constants.js";

describe("EMAIL_TOKEN_MAX_VALID", () => {
  it.each(["reset_request_email", "verify_request_email"] as const)(
    "equals the %s limit: every email of the hour stays usable",
    (scope) => {
      expect(EMAIL_TOKEN_MAX_VALID).toBe(THROTTLE_RULES[scope].limit);
    },
  );
});

describe("ACTIVE_LOAD_STATUSES_BY_ROLE", () => {
  it.each(Object.entries(ACTIVE_LOAD_STATUSES_BY_ROLE))(
    "uses only statuses of loads.status for %s (a typo would disable the block)",
    (_role, statuses) => {
      for (const status of statuses) expect(loads.status.enumValues).toContain(status);
    },
  );

  it("blocks a shipper with every status the 409 may carry", () => {
    expect([...ACTIVE_LOAD_STATUSES_BY_ROLE.shipper]).toEqual([
      ...ACCOUNT_DELETION_BLOCKING_STATUSES,
    ]);
  });
});
