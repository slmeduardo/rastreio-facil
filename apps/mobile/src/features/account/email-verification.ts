import type { AuthUser } from "@rastreio/shared";

/** Whether the account has to confirm its email, and whether it did. */
export type EmailVerification = "notApplicable" | "verified" | "pending";

/**
 * Pure (plan 0017; rules 3 and 4.5): only the driver withdraws the reward, so only the driver
 * confirms the email (the mirror of the API's `@Roles("driver")`). The role picks the screen, never
 * a permission: the API decides.
 */
export function emailVerificationOf(user: AuthUser): EmailVerification {
  switch (user.role) {
    case "shipper":
      return "notApplicable";
    case "driver":
      return user.emailVerified ? "verified" : "pending";
    default: {
      const _exhaustive: never = user.role;
      return _exhaustive;
    }
  }
}
