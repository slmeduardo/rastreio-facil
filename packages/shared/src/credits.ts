import { z } from "zod";

/** Same names as `CREDIT_ENTRY_KINDS` in `apps/api/src/db/schema.ts`. */
export const SHIPPER_CREDIT_ENTRY_KINDS = [
  "cancelled",
  "code_expired",
  "applied_to_load",
  "released_from_load",
  "account_deleted_forfeit",
  "refunded",
  "reserve_credit",
] as const;

/** Most recent entries returned by `GET /credits`. */
export const CREDIT_ENTRIES_LIMIT = 50;

/**
 * Credit balance and movements of the shipper's own account (`GET /credits`), newest first.
 * Positive `amountCents` enters the balance; negative leaves it.
 */
export const shipperCreditsSchema = z.object({
  balanceCents: z.int().nonnegative(),
  entries: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(SHIPPER_CREDIT_ENTRY_KINDS),
      amountCents: z.int(),
      createdAt: z.string(),
      load: z
        .object({
          id: z.uuid(),
          name: z.string().nullable(),
          pickupAddress: z.string(),
          dropoffAddress: z.string(),
        })
        .nullable(),
    }),
  ),
});
export type ShipperCredits = z.infer<typeof shipperCreditsSchema>;
