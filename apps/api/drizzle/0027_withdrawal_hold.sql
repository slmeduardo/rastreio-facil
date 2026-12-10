-- Safety period of the reward: 7 days instead of 24 h (rules 4.4 and 15). Same function as 0022;
-- entries already written keep their date (the ledger is append-only).
CREATE OR REPLACE FUNCTION "check_wallet_entry"() RETURNS trigger LANGUAGE plpgsql AS $$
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
