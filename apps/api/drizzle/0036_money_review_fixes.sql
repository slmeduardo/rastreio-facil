ALTER TABLE "cash_reconciliations" DROP CONSTRAINT "cash_reconciliations_parts_non_negative";--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ALTER COLUMN "provider_balance_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ALTER COLUMN "shipper_credits_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ALTER COLUMN "active_rewards_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ALTER COLUMN "driver_balances_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ALTER COLUMN "withdrawals_in_flight_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ALTER COLUMN "reserve_fund_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ALTER COLUMN "shortfall_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" ALTER COLUMN "amount_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ADD COLUMN "pending_credit_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "load_codes_revoked_at_idx" ON "load_codes" USING btree ("revoked_at") WHERE "load_codes"."revoked_at" is not null;--> statement-breakpoint
CREATE INDEX "loads_closed_idx" ON "loads" USING btree ("closed_at") WHERE "loads"."status" = 'closed';--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ADD CONSTRAINT "cash_reconciliations_parts_non_negative" CHECK ("cash_reconciliations"."shipper_credits_cents" >= 0 and "cash_reconciliations"."active_rewards_cents" >= 0 and "cash_reconciliations"."pending_credit_cents" >= 0 and "cash_reconciliations"."driver_balances_cents" >= 0 and "cash_reconciliations"."withdrawals_in_flight_cents" >= 0 and "cash_reconciliations"."reserve_fund_cents" >= 0);