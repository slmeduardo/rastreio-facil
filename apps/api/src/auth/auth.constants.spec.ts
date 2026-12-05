import { describe, expect, it } from "vitest";
import { EMAIL_TOKEN_MAX_VALID, THROTTLE_RULES } from "./auth.constants.js";

describe("EMAIL_TOKEN_MAX_VALID", () => {
  it.each(["reset_request_email", "verify_request_email"] as const)(
    "equals the %s limit: every email of the hour stays usable",
    (scope) => {
      expect(EMAIL_TOKEN_MAX_VALID).toBe(THROTTLE_RULES[scope].limit);
    },
  );
});
