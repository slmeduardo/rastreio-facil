import type { AuthUser } from "@rastreio/shared";
import { type EmailVerification, emailVerificationOf } from "./email-verification";

const DRIVER: AuthUser = {
  id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
  name: null,
  email: "ana@example.com",
  role: "driver",
  emailVerified: false,
  notifyByEmail: true,
};
const SHIPPER: AuthUser = { ...DRIVER, role: "shipper" };

describe("emailVerificationOf (rules 3 and 4.5)", () => {
  it.each<[string, AuthUser, EmailVerification]>([
    ["shipper, confirmed", { ...SHIPPER, emailVerified: true }, "notApplicable"],
    ["shipper, not confirmed", { ...SHIPPER, emailVerified: false }, "notApplicable"],
    ["driver, confirmed", { ...DRIVER, emailVerified: true }, "verified"],
    ["driver, not confirmed", { ...DRIVER, emailVerified: false }, "pending"],
  ])("%s → %s", (_name, user, expected) => {
    expect(emailVerificationOf(user)).toBe(expected);
  });
});
