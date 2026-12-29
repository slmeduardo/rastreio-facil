import { Injectable } from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";
import type { DbExecutor } from "../db/database.service.js";
import { driverPayoutProfiles, driverWalletEntries, withdrawals } from "../db/schema.js";

/** Reads of the driver ledger and what the account deletion does with the wallet (plan 0030). */
@Injectable()
export class DriverWalletService {
  /** Everything not yet withdrawn, the safety period included. */
  async total(executor: DbExecutor, driverId: string): Promise<number> {
    const [row] = await executor
      .select({ cents: sql<number>`coalesce(sum(${driverWalletEntries.amountCents}), 0)::int` })
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.driverId, driverId));
    return row?.cents ?? 0;
  }

  /**
   * The same function the database guard uses: every debit, and the credits whose effective date
   * has passed (`driver_available_cents`, which discounts rewards held under review).
   */
  async available(executor: DbExecutor, driverId: string): Promise<number> {
    const [row] = await executor.execute<{ cents: number }>(sql`
      select greatest(driver_available_cents(${driverId}::uuid), 0)::int as cents
    `);
    return row?.cents ?? 0;
  }

  /**
   * Latest effective date of the positive entries not yet available (the moment the pending part
   * can be withdrawn), or null when every entry is already available.
   */
  async releasesAt(executor: DbExecutor, driverId: string): Promise<string | null> {
    const { amountCents, availableAt, driverId: driver } = driverWalletEntries;
    const effective = sql`wallet_entry_available_at(${driverWalletEntries.loadId}, ${availableAt})`;
    const [row] = await executor.execute<{ at: Date | string | null }>(sql`
      select max(${effective}) as at
      from ${driverWalletEntries}
      where ${driver} = ${driverId}
        and ${amountCents} > 0
        and ${effective} > now()
    `);
    if (row?.at == null) return null;
    return (row.at instanceof Date ? row.at : new Date(row.at)).toISOString();
  }

  async hasProcessingWithdrawal(executor: DbExecutor, driverId: string): Promise<boolean> {
    const [row] = await executor
      .select({ id: withdrawals.id })
      .from(withdrawals)
      .where(and(eq(withdrawals.driverId, driverId), eq(withdrawals.status, "processing")))
      .limit(1);
    return row !== undefined;
  }

  /**
   * Records the loss of the balance and erases CPF and key. After a paid withdrawal the CPF stays,
   * as part of the financial record [A CONFIRMAR]. The caller holds the lock of the `users` row.
   */
  async closeOnAccountDeletion(tx: DbExecutor, driverId: string): Promise<void> {
    const cents = await this.total(tx, driverId);
    if (cents > 0) {
      await tx
        .insert(driverWalletEntries)
        .values({ driverId, kind: "account_deleted_forfeit", amountCents: -cents });
    }
    const [paid] = await tx
      .select({ id: withdrawals.id })
      .from(withdrawals)
      .where(and(eq(withdrawals.driverId, driverId), eq(withdrawals.status, "paid")))
      .limit(1);
    const ofDriver = eq(driverPayoutProfiles.driverId, driverId);
    if (paid) {
      await tx
        .update(driverPayoutProfiles)
        .set({ pixKey: null, pixKeyType: null, pixKeyChangedAt: null })
        .where(ofDriver);
    } else {
      await tx.delete(driverPayoutProfiles).where(ofDriver);
    }
  }
}
