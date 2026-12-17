import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { INVALID_IP_KEY, ipThrottleKey, throttleKeyHash } from "./throttle-key.js";

const SECRET = "a-unit-test-secret-with-32-chars!";
const SUBJECT = { email: "ana@example.com", ip: "203.0.113.7" };

describe("ipThrottleKey", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["::FFFF:cb00:7107", "203.0.113.7"],
    ["2001:db8:a:b:1:2:3:4", "2001:db8:a:b::/64"],
    ["2001:0db8:000a:000b::9", "2001:db8:a:b::/64"],
    ["2001:DB8:A:B::", "2001:db8:a:b::/64"],
    ["2001:db8::", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["abc", INVALID_IP_KEY],
    ["def", INVALID_IP_KEY],
    ["", INVALID_IP_KEY],
  ])("%s → %s", (ip, expected) => {
    expect(ipThrottleKey(ip)).toBe(expected);
  });
});

describe("throttleKeyHash", () => {
  it("is 64 lowercase hex characters", () => {
    expect(throttleKeyHash(SECRET, "login_email", SUBJECT)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs between scopes for the same value", () => {
    expect(throttleKeyHash(SECRET, "login_ip", SUBJECT)).not.toBe(
      throttleKeyHash(SECRET, "signup_ip", SUBJECT),
    );
  });

  it("differs between secrets", () => {
    expect(throttleKeyHash(SECRET, "login_email", SUBJECT)).not.toBe(
      throttleKeyHash(`${SECRET}2`, "login_email", SUBJECT),
    );
  });

  it("is not the sha256 of the value", () => {
    const keys = [
      throttleKeyHash(SECRET, "login_ip", SUBJECT),
      throttleKeyHash(SECRET, "login_email", SUBJECT),
    ];
    for (const value of [SUBJECT.email, SUBJECT.ip]) {
      expect(keys).not.toContain(createHash("sha256").update(value).digest("hex"));
    }
  });

  it("uses only what the scope counts", () => {
    const otherIp = { ...SUBJECT, ip: "203.0.113.8" };
    const otherEmail = { ...SUBJECT, email: "bia@example.com" };

    expect(throttleKeyHash(SECRET, "login_email", otherIp)).toBe(
      throttleKeyHash(SECRET, "login_email", SUBJECT),
    );
    expect(throttleKeyHash(SECRET, "login_ip", otherEmail)).toBe(
      throttleKeyHash(SECRET, "login_ip", SUBJECT),
    );
    expect(throttleKeyHash(SECRET, "login_email_ip", otherIp)).not.toBe(
      throttleKeyHash(SECRET, "login_email_ip", SUBJECT),
    );
    expect(throttleKeyHash(SECRET, "login_email_ip", otherEmail)).not.toBe(
      throttleKeyHash(SECRET, "login_email_ip", SUBJECT),
    );
  });

  it("puts the whole IPv6 /64 in one key", () => {
    expect(throttleKeyHash(SECRET, "login_ip", { ...SUBJECT, ip: "2001:db8:a:b::1" })).toBe(
      throttleKeyHash(SECRET, "login_ip", { ...SUBJECT, ip: "2001:db8:a:b:ffff::2" }),
    );
  });
});
