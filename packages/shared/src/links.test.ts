import { describe, expect, it } from "vitest";
import {
  LINK_TOKEN_PATHS,
  linkFragment,
  RESET_PASSWORD_PATH,
  readLinkFragment,
  VERIFY_EMAIL_PATH,
} from "./links.ts";

/** Same shape as the API tokens: 32 random bytes in base64url. */
const TOKEN = `${"A".repeat(21)}-_${"z".repeat(20)}`;

describe("LINK_TOKEN_PATHS", () => {
  it("holds both link screens", () => {
    expect(LINK_TOKEN_PATHS).toEqual([RESET_PASSWORD_PATH, VERIFY_EMAIL_PATH]);
    expect(RESET_PASSWORD_PATH).toBe("/reset-password");
    expect(VERIFY_EMAIL_PATH).toBe("/verify-email");
  });
});

describe("linkFragment", () => {
  it("writes the token parameter", () => {
    expect(linkFragment("abc")).toBe("#token=abc");
  });

  it.each([TOKEN, "a b&c=d#e%f/ç"])("round-trips %j through readLinkFragment", (token) => {
    expect(readLinkFragment(linkFragment(token))).toBe(token);
  });
});

describe("readLinkFragment", () => {
  it.each([
    ["#token=abc", "abc"],
    ["token=abc", "abc"],
    ["#foo=1&token=x", "x"],
    ["#token=x&token=y", "x"],
    [`#token=${TOKEN}`, TOKEN],
    ["#token=%E0%A4%A", "%E0%A4%A"],
  ])("reads %j as %j", (hash, token) => {
    expect(readLinkFragment(hash)).toBe(token);
  });

  it.each(["", "#", "#foo=1", "#token=", "#token", "#xtoken=1"])("reads %j as null", (hash) => {
    expect(readLinkFragment(hash)).toBeNull();
  });
});
