-- Wallet guards (plan 0030; rules 4.4, 4.5 and 11). Reuses reject_change() (0001) and
-- assert_user_active() (0008). The money moves by triggers: a completed load credits the reward, a
-- withdrawal debits the ledger and a failed one returns it.

-- Loads completed before the wallet existed: released 24 h after their conclusion. Runs before the
-- ledger guard, which would restart the safety period.
INSERT INTO "driver_wallet_entries" ("driver_id", "kind", "amount_cents", "load_id", "available_at")
  SELECT "driver_id", 'reward', "driver_reward_cents", "id", "closed_at" + interval '24 hours'
  FROM "loads"
  WHERE "status" = 'closed' AND "outcome" = 'completed' AND "driver_id" IS NOT NULL
    AND "driver_reward_cents" > 0;
--> statement-breakpoint
-- Every entry matches its origin, and a withdrawal never exceeds the available amount. The advisory
-- lock makes the entries of one driver take turns; the sums then see what was committed before.
-- Debits count at once, whatever their date. The times come from the database clock only: the safety
-- period starts when the load is closed here, not at the (device) time of the receipt.
CREATE FUNCTION "check_wallet_entry"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  valid boolean := false;
  available bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('driver_wallet:' || NEW."driver_id"::text, 0));
  NEW."created_at" := now();
  NEW."available_at" := now();
  IF NEW."kind" = 'reward' THEN
    -- 24 = REWARD_HOLD_HOURS in @rastreio/shared.
    NEW."available_at" := now() + interval '24 hours';
    valid := EXISTS (
      SELECT 1 FROM "loads"
      WHERE "id" = NEW."load_id" AND "driver_id" = NEW."driver_id" AND "status" = 'closed'
        AND "outcome" = 'completed' AND "driver_reward_cents" = NEW."amount_cents"
    );
  ELSIF NEW."kind" = 'withdrawal' THEN
    SELECT coalesce(sum("amount_cents") FILTER (
        WHERE "amount_cents" < 0 OR "available_at" <= now()), 0)
      INTO available FROM "driver_wallet_entries" WHERE "driver_id" = NEW."driver_id";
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
CREATE TRIGGER "driver_wallet_entries_guard" BEFORE INSERT ON "driver_wallet_entries"
  FOR EACH ROW EXECUTE FUNCTION "check_wallet_entry"();
--> statement-breakpoint
CREATE TRIGGER "driver_wallet_entries_append_only" BEFORE UPDATE OR DELETE ON "driver_wallet_entries"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "driver_wallet_entries_no_truncate" BEFORE TRUNCATE ON "driver_wallet_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE FUNCTION "credit_driver_reward"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "driver_wallet_entries" ("driver_id", "kind", "amount_cents", "load_id")
    VALUES (NEW."driver_id", 'reward', NEW."driver_reward_cents", NEW."id");
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "loads_credit_driver_reward" AFTER UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."status" <> 'closed' AND NEW."status" = 'closed' AND NEW."outcome" = 'completed'
    AND NEW."driver_id" IS NOT NULL AND NEW."driver_reward_cents" > 0
  )
  EXECUTE FUNCTION "credit_driver_reward"();
--> statement-breakpoint
CREATE TRIGGER "withdrawals_driver_active" BEFORE INSERT ON "withdrawals" FOR EACH ROW
  EXECUTE FUNCTION "assert_user_active"('driver_id');
--> statement-breakpoint
CREATE TRIGGER "withdrawals_start_processing" BEFORE INSERT ON "withdrawals" FOR EACH ROW
  WHEN (NEW."status" <> 'processing')
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE FUNCTION "debit_withdrawal"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "driver_wallet_entries" ("driver_id", "kind", "amount_cents", "withdrawal_id")
    VALUES (NEW."driver_id", 'withdrawal', -NEW."amount_cents", NEW."id");
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "withdrawals_debit" AFTER INSERT ON "withdrawals" FOR EACH ROW
  EXECUTE FUNCTION "debit_withdrawal"();
--> statement-breakpoint
-- Only the outcome is ever written, once: no second payment and no second return.
CREATE TRIGGER "withdrawals_final" BEFORE UPDATE ON "withdrawals" FOR EACH ROW
  WHEN (
    OLD."status" <> 'processing'
    OR NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."driver_id" IS DISTINCT FROM OLD."driver_id"
    OR NEW."request_id" IS DISTINCT FROM OLD."request_id"
    OR NEW."provider" IS DISTINCT FROM OLD."provider"
    OR NEW."amount_cents" IS DISTINCT FROM OLD."amount_cents"
    OR NEW."fee_cents" IS DISTINCT FROM OLD."fee_cents"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE FUNCTION "return_failed_withdrawal"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "driver_wallet_entries" ("driver_id", "kind", "amount_cents", "withdrawal_id")
    VALUES (NEW."driver_id", 'withdrawal_reversal', NEW."amount_cents", NEW."id");
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "withdrawals_return_failed" AFTER UPDATE ON "withdrawals" FOR EACH ROW
  WHEN (OLD."status" = 'processing' AND NEW."status" = 'failed')
  EXECUTE FUNCTION "return_failed_withdrawal"();
--> statement-breakpoint
CREATE TRIGGER "withdrawals_no_delete" BEFORE DELETE ON "withdrawals" FOR EACH ROW
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "withdrawals_no_truncate" BEFORE TRUNCATE ON "withdrawals"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "driver_payout_profiles_driver_active" BEFORE INSERT ON "driver_payout_profiles"
  FOR EACH ROW EXECUTE FUNCTION "assert_user_active"('driver_id');
--> statement-breakpoint
-- The CPF never changes (rule 3), and the waiting period of a new key (rule 11) cannot be
-- backdated: the database stamps it.
CREATE FUNCTION "guard_payout_profile"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."driver_id" IS DISTINCT FROM OLD."driver_id" OR NEW."cpf" IS DISTINCT FROM OLD."cpf" THEN
      RAISE EXCEPTION 'Change rejected by %', TG_NAME
        USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
    END IF;
    IF NEW."pix_key" IS NOT DISTINCT FROM OLD."pix_key"
      AND NEW."pix_key_type" IS NOT DISTINCT FROM OLD."pix_key_type" THEN
      NEW."pix_key_changed_at" := OLD."pix_key_changed_at";
      RETURN NEW;
    END IF;
  END IF;
  NEW."pix_key_changed_at" := CASE WHEN NEW."pix_key" IS NULL THEN NULL ELSE now() END;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "driver_payout_profiles_guard" BEFORE INSERT OR UPDATE ON "driver_payout_profiles"
  FOR EACH ROW EXECUTE FUNCTION "guard_payout_profile"();
