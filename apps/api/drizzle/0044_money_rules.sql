CREATE TABLE "reward_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"load_id" uuid NOT NULL,
	"driver_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reward_holds_reason_valid" CHECK ("reward_holds"."reason" in ('mocked_location', 'pix_returned'))
);
--> statement-breakpoint
ALTER TABLE "notification_outbox" DROP CONSTRAINT "notification_outbox_kind_valid";--> statement-breakpoint
ALTER TABLE "reward_holds" ADD CONSTRAINT "reward_holds_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_holds" ADD CONSTRAINT "reward_holds_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reward_holds_load_reason_unique" ON "reward_holds" USING btree ("load_id","reason");--> statement-breakpoint
CREATE INDEX "reward_holds_driver_idx" ON "reward_holds" USING btree ("driver_id");--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_kind_valid" CHECK ("notification_outbox"."kind" in ('driver_linked', 'tracking_started', 'load_completed', 'reward_pending', 'load_unproven', 'load_cancelled', 'address_edited', 'driver_released', 'reward_available', 'reward_held'));
--> statement-breakpoint
-- Reward holds (part 27; AC-27.3 and AC-27.4): append-only, written by the database only. The
-- reason must match the state of the load and its driver, the load must have no reward entry yet or
-- its reward must still be in the safety period, and the clock is the database's.
CREATE FUNCTION "guard_reward_hold"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  valid boolean := false;
BEGIN
  NEW."created_at" := now();
  IF NEW."reason" = 'mocked_location' THEN
    valid := EXISTS (
      SELECT 1 FROM "loads"
      WHERE "id" = NEW."load_id" AND "driver_id" = NEW."driver_id"
        AND "status" = 'closed' AND "outcome" = 'completed'
    );
  ELSIF NEW."reason" = 'pix_returned' THEN
    valid := EXISTS (
      SELECT 1 FROM "loads"
      WHERE "id" = NEW."load_id" AND "driver_id" = NEW."driver_id"
        AND (
          "status" IN ('linked', 'tracking')
          OR ("status" = 'closed' AND "outcome" = 'completed')
        )
    );
  END IF;
  -- A reward that is already available is not held (part 27): a late alert or MED records the
  -- case for support without freezing money the driver can already withdraw.
  IF valid AND EXISTS (
    SELECT 1 FROM "driver_wallet_entries"
    WHERE "load_id" = NEW."load_id" AND "kind" = 'reward' AND "available_at" <= now()
  ) THEN
    valid := false;
  END IF;
  IF NOT valid THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "reward_holds_guard" BEFORE INSERT ON "reward_holds"
  FOR EACH ROW EXECUTE FUNCTION "guard_reward_hold"();
--> statement-breakpoint
CREATE TRIGGER "reward_holds_append_only" BEFORE UPDATE OR DELETE ON "reward_holds"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "reward_holds_no_truncate" BEFORE TRUNCATE ON "reward_holds"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Effective release date of a wallet entry: its own date, or 7 days after the latest hold of its
-- load, whichever is later. 168 = RULES.REWARD_REVIEW_HOURS in @rastreio/shared. `greatest`
-- ignores the NULL when there is no hold; a NULL load id gives p_available_at.
CREATE FUNCTION "wallet_entry_available_at"(p_load_id uuid, p_available_at timestamptz)
  RETURNS timestamptz LANGUAGE sql STABLE
  SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT greatest(
    p_available_at,
    (SELECT max("created_at") FROM "reward_holds" WHERE "load_id" = p_load_id)
      + interval '168 hours'
  );
$$;
--> statement-breakpoint
-- What the driver can withdraw now: every debit, plus credits whose effective date has passed.
CREATE FUNCTION "driver_available_cents"(p_driver uuid) RETURNS bigint LANGUAGE sql STABLE
  SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(sum("amount_cents") FILTER (
    WHERE "amount_cents" < 0
      OR "wallet_entry_available_at"("load_id", "available_at") <= now()
  ), 0)::bigint
  FROM "driver_wallet_entries"
  WHERE "driver_id" = p_driver;
$$;
--> statement-breakpoint
-- Same function as 0027 (which pinned search_path in 0042); only the withdrawal branch changes:
-- the available amount now discounts rewards held for review.
CREATE OR REPLACE FUNCTION "check_wallet_entry"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  valid boolean := false;
  available bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('driver_wallet:' || NEW."driver_id"::text, 0));
  NEW."created_at" := now();
  NEW."available_at" := now();
  IF NEW."kind" = 'reward' THEN
    -- 168 = REWARD_HOLD_HOURS in @rastreio/shared.
    NEW."available_at" := now() + interval '168 hours';
    valid := EXISTS (
      SELECT 1 FROM "loads"
      WHERE "id" = NEW."load_id" AND "driver_id" = NEW."driver_id" AND "status" = 'closed'
        AND "outcome" = 'completed' AND "driver_reward_cents" = NEW."amount_cents"
    );
  ELSIF NEW."kind" = 'withdrawal' THEN
    available := "driver_available_cents"(NEW."driver_id");
    IF available + NEW."amount_cents" < 0 THEN
      RAISE EXCEPTION 'Change rejected by driver_wallet_no_overdraw'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'driver_wallet_no_overdraw';
    END IF;
    valid := EXISTS (
      SELECT 1 FROM "withdrawals"
      WHERE "id" = NEW."withdrawal_id" AND "driver_id" = NEW."driver_id"
        AND "status" = 'processing' AND "amount_cents" = -NEW."amount_cents"
    );
  ELSIF NEW."kind" = 'withdrawal_reversal' THEN
    valid := EXISTS (
      SELECT 1 FROM "withdrawals"
      WHERE "id" = NEW."withdrawal_id" AND "driver_id" = NEW."driver_id"
        AND "status" = 'failed' AND "amount_cents" = NEW."amount_cents"
    );
  ELSIF NEW."kind" = 'account_deleted_forfeit' THEN
    SELECT coalesce(sum("amount_cents"), 0) INTO available
      FROM "driver_wallet_entries" WHERE "driver_id" = NEW."driver_id";
    valid := NEW."amount_cents" = -available AND NOT EXISTS (
      SELECT 1 FROM "withdrawals"
      WHERE "driver_id" = NEW."driver_id" AND "status" = 'processing'
    );
  END IF;
  IF NOT valid THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- Reserve fund cap (ADR 0038; part 27; AC-27.2): least(80, cap - sum) under one lock.
-- 80 = RULES.RESERVE_FUND_CENTS_PER_LOAD and 200000 = RULES.RESERVE_FUND_CAP_CENTS.
CREATE OR REPLACE FUNCTION "credit_reserve_fund"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  amount bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('reserve_fund', 0));
  SELECT least(80, 200000 - coalesce(sum("amount_cents"), 0))::bigint INTO amount
    FROM "reserve_fund_entries";
  IF amount > 0 THEN
    INSERT INTO "reserve_fund_entries" ("load_id", "amount_cents")
      VALUES (NEW."id", amount);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "check_reserve_fund_entry"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  expected bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('reserve_fund', 0));
  -- The new row is not in the table yet (BEFORE INSERT); excluding it keeps the sum unchanged.
  SELECT least(80, 200000 - coalesce(sum("amount_cents"), 0))::bigint INTO expected
    FROM "reserve_fund_entries"
    WHERE "id" IS DISTINCT FROM NEW."id";
  IF NEW."amount_cents" IS DISTINCT FROM expected OR NOT EXISTS (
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
-- (a) The mocked_location alert holds the reward of that completed load, once, only while the
-- load has no reward entry yet or its reward is not yet available.
CREATE FUNCTION "hold_reward_mocked_location"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO "reward_holds" ("load_id", "driver_id", "reason")
    SELECT "id", "driver_id", 'mocked_location' FROM "loads"
    WHERE "id" = NEW."load_id" AND "driver_id" IS NOT NULL
      AND "status" = 'closed' AND "outcome" = 'completed'
      AND NOT EXISTS (
        SELECT 1 FROM "driver_wallet_entries"
        WHERE "load_id" = NEW."load_id" AND "kind" = 'reward' AND "available_at" <= now()
      )
    ON CONFLICT ("load_id", "reason") DO NOTHING;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "fraud_flags_hold_reward" AFTER INSERT ON "fraud_flags" FOR EACH ROW
  WHEN (NEW."kind" = 'mocked_location')
  EXECUTE FUNCTION "hold_reward_mocked_location"();
--> statement-breakpoint
-- (b) A MED on a linked, tracking or completed load holds its reward, once, only while the load
-- has no reward entry yet or its reward is not yet available.
CREATE FUNCTION "hold_reward_pix_returned"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO "reward_holds" ("load_id", "driver_id", "reason")
    SELECT "l"."id", "l"."driver_id", 'pix_returned'
    FROM "pix_charges" "c"
    JOIN "loads" "l" ON "l"."id" = "c"."load_id"
    WHERE "c"."id" = NEW."charge_id" AND "l"."driver_id" IS NOT NULL
      AND (
        "l"."status" IN ('linked', 'tracking')
        OR ("l"."status" = 'closed' AND "l"."outcome" = 'completed')
      )
      AND NOT EXISTS (
        SELECT 1 FROM "driver_wallet_entries"
        WHERE "load_id" = "l"."id" AND "kind" = 'reward' AND "available_at" <= now()
      )
    ON CONFLICT ("load_id", "reason") DO NOTHING;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "pix_charge_reversals_hold_reward" AFTER INSERT ON "pix_charge_reversals"
  FOR EACH ROW WHEN (NEW."reason" = 'med')
  EXECUTE FUNCTION "hold_reward_pix_returned"();
--> statement-breakpoint
-- Every hold enqueues one reward_held notification to the driver.
CREATE FUNCTION "notify_reward_held"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM "enqueue_notification"(
    NEW."driver_id", 'reward_held', NEW."load_id",
    'reward_held:' || NEW."load_id"::text || ':' || NEW."reason"
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "reward_holds_notify" AFTER INSERT ON "reward_holds"
  FOR EACH ROW EXECUTE FUNCTION "notify_reward_held"();