import { describe, expect, it } from "vitest";
import {
  PIX_SIGNATURE_TOLERANCE_SECONDS,
  signPixWebhook,
  verifyPixSignature,
} from "./pix-signature.js";

const secret = Buffer.from("a".repeat(32));
const body = Buffer.from('{"eventId":"1"}');
const NOW = 1_800_000_000;
const header = signPixWebhook(secret, body, NOW);
const [time = "", signature = ""] = header.split(",");

describe("verifyPixSignature", () => {
  it("accepts the signed bytes, also next to another signature (rotation)", () => {
    expect(verifyPixSignature(secret, body, header, NOW)).toBe(true);
    const rotated = `${time},v1=${"0".repeat(64)},${signature}`;
    expect(verifyPixSignature(secret, body, rotated, NOW)).toBe(true);
  });

  it("accepts up to the tolerance, past or future, and nothing beyond", () => {
    for (const side of [-1, 1]) {
      const edge = NOW + side * PIX_SIGNATURE_TOLERANCE_SECONDS;
      expect(verifyPixSignature(secret, body, header, edge)).toBe(true);
      expect(verifyPixSignature(secret, body, header, edge + side)).toBe(false);
    }
  });

  it.each([
    ["no header", undefined],
    ["a repeated header", [header, header]],
    ["no time", signature],
    ["no signature", time],
    ["two times", `${time},${header}`],
    ["another time", `t=${NOW + 1},${signature}`],
    ["a short signature", `${time},v1=abcd`],
    ["an unknown part", `${header},x=1`],
    ["too many signatures", `${header},${Array(5).fill(signature).join(",")}`],
  ])("refuses %s", (_label, value) => {
    expect(verifyPixSignature(secret, body, value, NOW)).toBe(false);
  });

  it("refuses another body or secret", () => {
    expect(verifyPixSignature(secret, Buffer.from('{"eventId":"2"}'), header, NOW)).toBe(false);
    expect(verifyPixSignature(Buffer.from("b".repeat(32)), body, header, NOW)).toBe(false);
  });
});
