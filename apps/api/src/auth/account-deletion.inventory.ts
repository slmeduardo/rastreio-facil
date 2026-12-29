/**
 * What the account deletion (plan 0008) does with each column of `users` and each foreign key that
 * points to `users`. The legal basis and the retention of each item are in docs/architecture/auth.md ("Exclusão
 * de conta"). schema.int-spec.ts compares this map with the database (exact equality): a new column
 * or FK fails until its plan declares what happens to it here and in the table of that document.
 */

/**
 * - `kept`: stays as it is (pseudonymous, tied to the id only);
 * - `set`: written by the deletion (`deleted_at`);
 * - `anonymized`: overwritten by the deletion; `users_deleted_anonymized` requires it.
 */
export type UserColumnFate = "kept" | "set" | "anonymized";

export interface UserForeignKeyFate {
  /** `deleted`: the deletion deletes the rows; `kept`: they keep pointing to the pseudonymous row. */
  onDelete: "deleted" | "kept";
  /**
   * The table has the `assert_user_active` trigger (decision 9): nothing new points to a deleted
   * account. Every FK that creates an active link gets it in the plan that first writes the table.
   */
  guard: boolean;
}

export interface AccountDeletionInventory {
  /** Keyed by the Postgres (snake_case) column name. */
  usersColumns: Record<string, UserColumnFate>;
  /** Keyed by `<table>.<column>` (snake_case). */
  userForeignKeys: Record<string, UserForeignKeyFate>;
}

export const ACCOUNT_DELETION_INVENTORY = {
  usersColumns: {
    id: "kept",
    role: "kept",
    created_at: "kept",
    updated_at: "kept",
    deleted_at: "set",
    name: "anonymized",
    email: "anonymized",
    password_hash: "anonymized",
    email_verified_at: "anonymized",
    password_changed_at: "anonymized",
    // Bans (part 09): kept as they are; banning deletes the sessions before any deletion.
    banned_at: "kept",
    ban_reason: "kept",
    // E-mail notifications preference (part 08): kept as it is.
    notify_by_email: "kept",
  },
  userForeignKeys: {
    "sessions.user_id": { onDelete: "deleted", guard: true },
    "email_tokens.user_id": { onDelete: "deleted", guard: true },
    "terms_acceptances.user_id": { onDelete: "kept", guard: false },
    "loads.shipper_id": { onDelete: "kept", guard: true },
    "shipper_credit_entries.shipper_id": { onDelete: "kept", guard: true },
    // Written only by the ledger trigger, which is already guarded.
    "shipper_credit_balances.shipper_id": { onDelete: "kept", guard: false },
    "loads.driver_id": { onDelete: "kept", guard: true },
    "load_codes.used_by": { onDelete: "kept", guard: true },
    // Proof of delivery: the row and the photo stay.
    "delivery_receipts.driver_id": { onDelete: "kept", guard: true },
    // CPF and Pix key: the row is deleted; after a paid withdrawal only the CPF stays (financial
    // record), without the key.
    "driver_payout_profiles.driver_id": { onDelete: "deleted", guard: true },
    "withdrawals.driver_id": { onDelete: "kept", guard: true },
    // Written by triggers of loads and withdrawals (already guarded) and by the deletion itself.
    "driver_wallet_entries.driver_id": { onDelete: "kept", guard: false },
    // Fraud records: kept pointing to the pseudonym; written by the ban service and daily task.
    "banned_cpfs.source_user_id": { onDelete: "kept", guard: false },
    "fraud_flags.user_id": { onDelete: "kept", guard: false },
    "fraud_flags.other_user_id": { onDelete: "kept", guard: false },
    // Rewards under review (part 27): written by triggers of fraud_flags and pix_charge_reversals.
    "reward_holds.driver_id": { onDelete: "kept", guard: false },
    // Money requests of support (part 28): financial record, kept pointing to the pseudonym; the
    // request trigger refuses a deleted target user.
    "money_requests.user_id": { onDelete: "kept", guard: true },
    // Notification outbox (part 08): written by event triggers; the worker skips a deleted account.
    "notification_outbox.user_id": { onDelete: "kept", guard: false },
    // Device info (part 17): devices of the account are deleted; the banned installations stay.
    "user_devices.user_id": { onDelete: "deleted", guard: true },
    "banned_installations.source_user_id": { onDelete: "kept", guard: false },
  },
} as const satisfies AccountDeletionInventory;
