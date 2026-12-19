CREATE TABLE "cash_reconciliations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ran_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_balance_cents" integer NOT NULL,
	"shipper_credits_cents" integer NOT NULL,
	"active_rewards_cents" integer NOT NULL,
	"driver_balances_cents" integer NOT NULL,
	"withdrawals_in_flight_cents" integer NOT NULL,
	"reserve_fund_cents" integer NOT NULL,
	"credit_mismatches" integer NOT NULL,
	"shortfall_cents" integer NOT NULL,
	"ok" boolean NOT NULL,
	CONSTRAINT "cash_reconciliations_shortfall_non_negative" CHECK ("cash_reconciliations"."shortfall_cents" >= 0),
	CONSTRAINT "cash_reconciliations_credit_mismatches_non_negative" CHECK ("cash_reconciliations"."credit_mismatches" >= 0),
	CONSTRAINT "cash_reconciliations_parts_non_negative" CHECK ("cash_reconciliations"."shipper_credits_cents" >= 0 and "cash_reconciliations"."active_rewards_cents" >= 0 and "cash_reconciliations"."driver_balances_cents" >= 0 and "cash_reconciliations"."withdrawals_in_flight_cents" >= 0 and "cash_reconciliations"."reserve_fund_cents" >= 0),
	CONSTRAINT "cash_reconciliations_ok_matches" CHECK ("cash_reconciliations"."ok" = ("cash_reconciliations"."shortfall_cents" = 0 and "cash_reconciliations"."credit_mismatches" = 0))
);
--> statement-breakpoint
CREATE TABLE "reserve_fund_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"load_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reserve_fund_entries_amount_positive" CHECK ("reserve_fund_entries"."amount_cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" ADD CONSTRAINT "reserve_fund_entries_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_reconciliations_ran_at_idx" ON "cash_reconciliations" USING btree ("ran_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "reserve_fund_entries_load_unique" ON "reserve_fund_entries" USING btree ("load_id");
--> statement-breakpoint
-- Reserve fund (ADR 0038; rule 15 item 5): R$ 0,80 per completed load. Loads completed before the
-- ledger existed get their entry once, like the wallet rewards of 0022 did. Lock loads and
-- reserve_fund_entries against concurrent writes until the triggers are in place.
LOCK TABLE "loads" IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
INSERT INTO "reserve_fund_entries" ("load_id", "amount_cents")
  SELECT "id", 80 FROM "loads"
  WHERE "status" = 'closed' AND "outcome" = 'completed';
--> statement-breakpoint
-- Only a completed load has a reserve entry, always of 80 cents (RULES.RESERVE_FUND_CENTS_PER_LOAD).
CREATE FUNCTION "check_reserve_fund_entry"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."amount_cents" <> 80 OR NOT EXISTS (
    SELECT 1 FROM "loads"
    WHERE "id" = NEW."load_id" AND "status" = 'closed' AND "outcome" = 'completed'
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "reserve_fund_entries_guard" BEFORE INSERT ON "reserve_fund_entries"
  FOR EACH ROW EXECUTE FUNCTION "check_reserve_fund_entry"();
--> statement-breakpoint
CREATE TRIGGER "reserve_fund_entries_append_only" BEFORE UPDATE OR DELETE ON "reserve_fund_entries"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "reserve_fund_entries_no_truncate" BEFORE TRUNCATE ON "reserve_fund_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- The reserve entry is written in the same transaction that completes the load (receipt or shipper
-- close). The transition happens once (loads_final_state_immutable) and load_id is unique.
CREATE FUNCTION "credit_reserve_fund"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- 80 = RULES.RESERVE_FUND_CENTS_PER_LOAD in @rastreio/shared.
  INSERT INTO "reserve_fund_entries" ("load_id", "amount_cents")
    VALUES (NEW."id", 80);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "loads_credit_reserve_fund" AFTER UPDATE ON "loads" FOR EACH ROW
  WHEN (OLD."status" <> 'closed' AND NEW."status" = 'closed' AND NEW."outcome" = 'completed')
  EXECUTE FUNCTION "credit_reserve_fund"();
--> statement-breakpoint
CREATE TRIGGER "cash_reconciliations_append_only" BEFORE UPDATE OR DELETE ON "cash_reconciliations"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "cash_reconciliations_no_truncate" BEFORE TRUNCATE ON "cash_reconciliations"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();