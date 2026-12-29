CREATE TABLE "load_outcome_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"load_id" uuid NOT NULL,
	"money_request_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "money_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"amount_cents" integer NOT NULL,
	"load_id" uuid,
	"user_id" uuid,
	"payment_end_to_end_id" text,
	"decision" text,
	"reason" text NOT NULL,
	"driver_message" text,
	"requested_by" uuid NOT NULL,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"not_before" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"failure_code" text,
	CONSTRAINT "money_requests_kind_valid" CHECK ("money_requests"."kind" in ('reward_hold_decision', 'pix_refund', 'credit_refund', 'reserve_payout', 'outcome_correction')),
	CONSTRAINT "money_requests_status_valid" CHECK ("money_requests"."status" in ('pending', 'executed', 'rejected', 'cancelled', 'failed', 'expired')),
	CONSTRAINT "money_requests_decision_valid" CHECK ("money_requests"."decision" is null or "money_requests"."decision" in ('release', 'forfeit')),
	CONSTRAINT "money_requests_amount_non_negative" CHECK ("money_requests"."amount_cents" >= 0),
	CONSTRAINT "money_requests_reason_length" CHECK (char_length("money_requests"."reason") between 1 and 500),
	CONSTRAINT "money_requests_driver_message_length" CHECK ("money_requests"."driver_message" is null or char_length("money_requests"."driver_message") between 1 and 300),
	CONSTRAINT "money_requests_driver_message_matches_decision" CHECK (("money_requests"."decision" = 'forfeit') = ("money_requests"."driver_message" is not null)),
	CONSTRAINT "money_requests_payment_end_to_end_id_format" CHECK ("money_requests"."payment_end_to_end_id" is null or "money_requests"."payment_end_to_end_id" ~ '^[A-Za-z0-9]{1,64}$'),
	CONSTRAINT "money_requests_target_matches_kind" CHECK ((("money_requests"."kind" in ('reward_hold_decision', 'credit_refund', 'outcome_correction') and "money_requests"."load_id" is not null and "money_requests"."user_id" is null and "money_requests"."payment_end_to_end_id" is null) or ("money_requests"."kind" = 'pix_refund' and "money_requests"."load_id" is null and "money_requests"."user_id" is null and "money_requests"."payment_end_to_end_id" is not null) or ("money_requests"."kind" = 'reserve_payout' and "money_requests"."load_id" is null and "money_requests"."user_id" is not null and "money_requests"."payment_end_to_end_id" is null)) and (("money_requests"."kind" = 'reward_hold_decision') = ("money_requests"."decision" is not null))),
	CONSTRAINT "money_requests_reserve_payout_amount_valid" CHECK ("money_requests"."kind" <> 'reserve_payout' or "money_requests"."amount_cents" between 1 and 10000),
	CONSTRAINT "money_requests_decided_by_matches_status" CHECK (("money_requests"."status" in ('executed', 'rejected', 'cancelled', 'failed')) = ("money_requests"."decided_by" is not null)),
	CONSTRAINT "money_requests_decided_at_matches_status" CHECK (("money_requests"."status" = 'pending') = ("money_requests"."decided_at" is null)),
	CONSTRAINT "money_requests_failure_code_matches_status" CHECK (("money_requests"."status" = 'failed') = ("money_requests"."failure_code" is not null)),
	CONSTRAINT "money_requests_failure_code_length" CHECK ("money_requests"."failure_code" is null or char_length("money_requests"."failure_code") between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "reward_hold_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"load_id" uuid NOT NULL,
	"money_request_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reward_hold_decisions_decision_valid" CHECK ("reward_hold_decisions"."decision" in ('release', 'forfeit'))
);
--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" DROP CONSTRAINT "driver_wallet_entries_kind_valid";--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" DROP CONSTRAINT "driver_wallet_entries_sign_matches_kind";--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" DROP CONSTRAINT "driver_wallet_entries_origin_matches_kind";--> statement-breakpoint
ALTER TABLE "notification_outbox" DROP CONSTRAINT "notification_outbox_kind_valid";--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" DROP CONSTRAINT "reserve_fund_entries_amount_positive";--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" DROP CONSTRAINT "shipper_credit_entries_kind_valid";--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" DROP CONSTRAINT "shipper_credit_entries_sign_matches_kind";--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" DROP CONSTRAINT "shipper_credit_entries_load_matches_kind";--> statement-breakpoint
DROP INDEX "driver_wallet_entries_load_unique";--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" ALTER COLUMN "load_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" ADD COLUMN "money_request_id" uuid;--> statement-breakpoint
ALTER TABLE "pix_charge_reversals" ADD COLUMN "payment_end_to_end_id" text;--> statement-breakpoint
ALTER TABLE "pix_charge_reversals" ADD COLUMN "money_request_id" uuid;--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" ADD COLUMN "kind" text DEFAULT 'load_completion' NOT NULL;--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" ADD COLUMN "money_request_id" uuid;--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" ADD COLUMN "money_request_id" uuid;--> statement-breakpoint
ALTER TABLE "load_outcome_corrections" ADD CONSTRAINT "load_outcome_corrections_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "load_outcome_corrections" ADD CONSTRAINT "load_outcome_corrections_money_request_id_money_requests_id_fk" FOREIGN KEY ("money_request_id") REFERENCES "public"."money_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_requests" ADD CONSTRAINT "money_requests_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_requests" ADD CONSTRAINT "money_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_requests" ADD CONSTRAINT "money_requests_requested_by_admins_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_requests" ADD CONSTRAINT "money_requests_decided_by_admins_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_hold_decisions" ADD CONSTRAINT "reward_hold_decisions_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_hold_decisions" ADD CONSTRAINT "reward_hold_decisions_money_request_id_money_requests_id_fk" FOREIGN KEY ("money_request_id") REFERENCES "public"."money_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "load_outcome_corrections_load_unique" ON "load_outcome_corrections" USING btree ("load_id");--> statement-breakpoint
CREATE UNIQUE INDEX "load_outcome_corrections_money_request_unique" ON "load_outcome_corrections" USING btree ("money_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "money_requests_pending_target_unique" ON "money_requests" USING btree ("kind",coalesce("load_id", '00000000-0000-4000-8000-000000000000'::uuid),coalesce("user_id", '00000000-0000-4000-8000-000000000000'::uuid),coalesce("payment_end_to_end_id", '')) WHERE "money_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "money_requests_created_idx" ON "money_requests" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reward_hold_decisions_load_unique" ON "reward_hold_decisions" USING btree ("load_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reward_hold_decisions_money_request_unique" ON "reward_hold_decisions" USING btree ("money_request_id");--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" ADD CONSTRAINT "driver_wallet_entries_money_request_id_money_requests_id_fk" FOREIGN KEY ("money_request_id") REFERENCES "public"."money_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pix_charge_reversals" ADD CONSTRAINT "pix_charge_reversals_money_request_id_money_requests_id_fk" FOREIGN KEY ("money_request_id") REFERENCES "public"."money_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" ADD CONSTRAINT "reserve_fund_entries_money_request_id_money_requests_id_fk" FOREIGN KEY ("money_request_id") REFERENCES "public"."money_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" ADD CONSTRAINT "shipper_credit_entries_money_request_id_money_requests_id_fk" FOREIGN KEY ("money_request_id") REFERENCES "public"."money_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "driver_wallet_entries_load_paying_unique" ON "driver_wallet_entries" USING btree ("load_id") WHERE "driver_wallet_entries"."kind" in ('reward', 'reward_correction');--> statement-breakpoint
CREATE UNIQUE INDEX "driver_wallet_entries_load_forfeit_unique" ON "driver_wallet_entries" USING btree ("load_id") WHERE "driver_wallet_entries"."kind" = 'reward_forfeit';--> statement-breakpoint
CREATE UNIQUE INDEX "driver_wallet_entries_money_request_unique" ON "driver_wallet_entries" USING btree ("money_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pix_charge_reversals_payment_end_to_end_unique" ON "pix_charge_reversals" USING btree ("payment_end_to_end_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pix_charge_reversals_money_request_unique" ON "pix_charge_reversals" USING btree ("money_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reserve_fund_entries_money_request_unique" ON "reserve_fund_entries" USING btree ("money_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shipper_credit_entries_money_request_unique" ON "shipper_credit_entries" USING btree ("money_request_id");--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" ADD CONSTRAINT "driver_wallet_entries_kind_valid" CHECK ("driver_wallet_entries"."kind" in ('reward', 'withdrawal', 'withdrawal_reversal', 'account_deleted_forfeit', 'reward_forfeit', 'reserve_credit', 'reward_correction'));--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" ADD CONSTRAINT "driver_wallet_entries_sign_matches_kind" CHECK ("driver_wallet_entries"."amount_cents" <> 0 and ("driver_wallet_entries"."kind" in ('withdrawal', 'account_deleted_forfeit', 'reward_forfeit')) = ("driver_wallet_entries"."amount_cents" < 0));--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" ADD CONSTRAINT "driver_wallet_entries_origin_matches_kind" CHECK (("driver_wallet_entries"."kind" in ('reward', 'reward_correction', 'reward_forfeit')) = ("driver_wallet_entries"."load_id" is not null) and ("driver_wallet_entries"."kind" in ('withdrawal', 'withdrawal_reversal')) = ("driver_wallet_entries"."withdrawal_id" is not null) and ("driver_wallet_entries"."kind" = 'reserve_credit') = ("driver_wallet_entries"."money_request_id" is not null));--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_kind_valid" CHECK ("notification_outbox"."kind" in ('driver_linked', 'tracking_started', 'load_completed', 'reward_pending', 'load_unproven', 'load_cancelled', 'address_edited', 'driver_released', 'reward_available', 'reward_held', 'reward_released', 'reward_forfeited'));--> statement-breakpoint
ALTER TABLE "pix_charge_reversals" ADD CONSTRAINT "pix_charge_reversals_payment_end_to_end_id_format" CHECK ("pix_charge_reversals"."payment_end_to_end_id" is null or "pix_charge_reversals"."payment_end_to_end_id" ~ '^[A-Za-z0-9]{1,64}$');--> statement-breakpoint
ALTER TABLE "pix_charge_reversals" ADD CONSTRAINT "pix_charge_reversals_support_matches_origin" CHECK (("pix_charge_reversals"."origin" = 'support') = ("pix_charge_reversals"."money_request_id" is not null and "pix_charge_reversals"."payment_end_to_end_id" is not null));--> statement-breakpoint
ALTER TABLE "pix_charge_reversals" ADD CONSTRAINT "pix_charge_reversals_support_is_refund" CHECK ("pix_charge_reversals"."origin" <> 'support' or "pix_charge_reversals"."reason" = 'refund');--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" ADD CONSTRAINT "reserve_fund_entries_kind_valid" CHECK ("reserve_fund_entries"."kind" in ('load_completion', 'payout'));--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" ADD CONSTRAINT "reserve_fund_entries_sign_matches_kind" CHECK ("reserve_fund_entries"."amount_cents" <> 0 and ("reserve_fund_entries"."kind" = 'payout') = ("reserve_fund_entries"."amount_cents" < 0));--> statement-breakpoint
ALTER TABLE "reserve_fund_entries" ADD CONSTRAINT "reserve_fund_entries_origin_matches_kind" CHECK (("reserve_fund_entries"."kind" = 'load_completion' and "reserve_fund_entries"."load_id" is not null and "reserve_fund_entries"."money_request_id" is null) or ("reserve_fund_entries"."kind" = 'payout' and "reserve_fund_entries"."load_id" is null and "reserve_fund_entries"."money_request_id" is not null));--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" ADD CONSTRAINT "shipper_credit_entries_money_request_matches_kind" CHECK (("shipper_credit_entries"."kind" in ('refunded', 'reserve_credit')) = ("shipper_credit_entries"."money_request_id" is not null));--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" ADD CONSTRAINT "shipper_credit_entries_kind_valid" CHECK ("shipper_credit_entries"."kind" in ('cancelled', 'code_expired', 'applied_to_load', 'released_from_load', 'account_deleted_forfeit', 'refunded', 'reserve_credit'));--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" ADD CONSTRAINT "shipper_credit_entries_sign_matches_kind" CHECK ("shipper_credit_entries"."amount_cents" <> 0 and ("shipper_credit_entries"."kind" in ('applied_to_load', 'account_deleted_forfeit', 'refunded')) = ("shipper_credit_entries"."amount_cents" < 0));--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" ADD CONSTRAINT "shipper_credit_entries_load_matches_kind" CHECK (("shipper_credit_entries"."kind" in ('account_deleted_forfeit', 'reserve_credit')) = ("shipper_credit_entries"."load_id" is null));--> statement-breakpoint
-- Money requests (part 28; ADR 0043): two superadmins, or 24 h with only one, before any money
-- moves. The database validates the target twice (request and execution), locks load -> charge ->
-- wallet, stores the state transition once and applies the money effects by trigger.
-- 24 = RULES.MONEY_REQUEST_SINGLE_ADMIN_WAIT_HOURS, 7 = RULES.MONEY_REQUEST_EXPIRY_DAYS,
-- 90 = RULES.OUTCOME_CORRECTION_MAX_DAYS, 10000 = RULES.RESERVE_PAYOUT_MAX_CENTS in @rastreio/shared.
CREATE FUNCTION "validate_money_request_target"(
  p_kind text,
  p_load_id uuid,
  p_user_id uuid,
  p_payment_end_to_end_id text,
  p_amount_cents integer,
  p_decision text,
  p_execution boolean
) RETURNS integer LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_load "loads"%ROWTYPE;
  v_charge "pix_charges"%ROWTYPE;
  v_payment "pix_payments"%ROWTYPE;
  v_user "users"%ROWTYPE;
  v_entry "driver_wallet_entries"%ROWTYPE;
  v_credit bigint;
  v_balance bigint;
  v_fund bigint;
  v_amount integer;
  v_extra bigint;
  v_resolved bigint;
  v_reversed bigint;
  v_has_applied boolean;
BEGIN
  IF p_kind = 'reward_hold_decision' THEN
    SELECT * INTO v_load FROM "loads" WHERE "id" = p_load_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'money_request_invalid_target: load not found'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF v_load."status" <> 'closed' OR v_load."outcome" <> 'completed' THEN
      RAISE EXCEPTION 'money_request_invalid_target: load is not closed as completed'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "reward_holds" WHERE "load_id" = p_load_id) THEN
      RAISE EXCEPTION 'money_request_invalid_target: load has no reward hold'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF EXISTS (SELECT 1 FROM "reward_hold_decisions" WHERE "load_id" = p_load_id) THEN
      RAISE EXCEPTION 'money_request_invalid_target: reward review already decided'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    -- 168 = REWARD_REVIEW_HOURS in @rastreio/shared.
    IF (SELECT max("created_at") FROM "reward_holds" WHERE "load_id" = p_load_id)
      + interval '168 hours' <= now() THEN
      RAISE EXCEPTION 'money_request_invalid_target: reward review expired'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT * INTO v_entry FROM "driver_wallet_entries"
      WHERE "load_id" = p_load_id AND "kind" IN ('reward', 'reward_correction')
      ORDER BY "created_at" LIMIT 1;
    IF NOT FOUND OR v_entry."driver_id" IS DISTINCT FROM v_load."driver_id" THEN
      RAISE EXCEPTION 'money_request_invalid_target: load has no reward entry'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF "wallet_entry_available_at"(p_load_id, v_entry."available_at") <= now() THEN
      RAISE EXCEPTION 'money_request_invalid_target: reward review already released'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF p_decision IS NULL OR p_decision NOT IN ('release', 'forfeit') THEN
      RAISE EXCEPTION 'money_request_invalid_target: invalid reward decision'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    v_amount := v_entry."amount_cents";
  ELSIF p_kind = 'pix_refund' THEN
    SELECT * INTO v_payment FROM "pix_payments" WHERE "end_to_end_id" = p_payment_end_to_end_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'money_request_invalid_target: payment not found'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT l.* INTO v_load
      FROM "loads" l
      JOIN "pix_charges" c ON c."load_id" = l."id"
      WHERE c."id" = v_payment."charge_id"
      FOR UPDATE OF l;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'money_request_invalid_target: payment charge has no load'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT * INTO v_charge FROM "pix_charges" WHERE "id" = v_payment."charge_id" FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'money_request_invalid_target: payment charge not found'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF v_payment."disposition" NOT IN ('late', 'duplicate', 'amount_mismatch') THEN
      RAISE EXCEPTION 'money_request_invalid_target: payment is not returnable'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "pix_charge_reversals"
      WHERE "payment_end_to_end_id" = p_payment_end_to_end_id
    ) THEN
      RAISE EXCEPTION 'money_request_invalid_target: payment already refunded'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT coalesce(sum("amount_cents"), 0) INTO v_extra
      FROM "pix_payments"
      WHERE "charge_id" = v_charge."id" AND "disposition" <> 'applied';
    v_has_applied := EXISTS (
      SELECT 1 FROM "pix_payments"
      WHERE "charge_id" = v_charge."id" AND "disposition" = 'applied'
    );
    SELECT coalesce(sum("amount_cents") FILTER (WHERE NOT v_has_applied OR "reason" <> 'med'), 0)
      INTO v_resolved
      FROM "pix_charge_reversals"
      WHERE "charge_id" = v_charge."id";
    IF v_payment."amount_cents" > greatest(0, v_extra - v_resolved) THEN
      RAISE EXCEPTION 'money_request_invalid_target: payment exceeds unreturned extra'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "pix_charge_reversals"
      WHERE "charge_id" = v_charge."id" AND "reason" = 'med'
    ) AND v_has_applied AND EXISTS (
      SELECT 1 FROM "pix_payments"
      WHERE "charge_id" = v_charge."id" AND "disposition" <> 'applied'
    ) THEN
      RAISE EXCEPTION 'money_request_invalid_target: ambiguous MED on charge'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    v_amount := v_payment."amount_cents";
  ELSIF p_kind = 'credit_refund' THEN
    SELECT * INTO v_load FROM "loads" WHERE "id" = p_load_id FOR UPDATE;
    IF NOT FOUND OR v_load."status" <> 'closed' OR v_load."outcome" NOT IN ('cancelled', 'code_expired') THEN
      RAISE EXCEPTION 'money_request_invalid_target: load is not cancelled or expired'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT * INTO v_charge FROM "pix_charges" WHERE "load_id" = p_load_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'money_request_invalid_target: load has no Pix charge'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT * INTO v_payment FROM "pix_payments"
      WHERE "charge_id" = v_charge."id" AND "disposition" = 'applied';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'money_request_invalid_target: load has no applied Pix payment'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT coalesce(sum("amount_cents") FILTER (
      WHERE "payment_end_to_end_id" IS NULL OR "payment_end_to_end_id" = v_payment."end_to_end_id"
    ), 0) INTO v_reversed
      FROM "pix_charge_reversals"
      WHERE "charge_id" = v_charge."id";
    IF v_reversed >= v_payment."amount_cents" THEN
      RAISE EXCEPTION 'money_request_invalid_target: applied payment fully reversed'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT coalesce(sum("amount_cents"), 0) INTO v_credit
      FROM "shipper_credit_entries"
      WHERE "load_id" = p_load_id AND "kind" IN ('cancelled', 'code_expired');
    IF v_credit <= 0 THEN
      RAISE EXCEPTION 'money_request_invalid_target: load has no credit to refund'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "shipper_credit_entries"
      WHERE "load_id" = p_load_id AND "kind" = 'refunded'
    ) THEN
      RAISE EXCEPTION 'money_request_invalid_target: credit already refunded'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT "balance_cents" INTO v_balance
      FROM "shipper_credit_balances"
      WHERE "shipper_id" = v_load."shipper_id" FOR UPDATE;
    IF NOT FOUND THEN
      v_balance := 0;
    END IF;
    v_amount := least(v_credit, v_balance, v_payment."amount_cents" - v_reversed)::integer;
    IF v_amount <= 0 THEN
      RAISE EXCEPTION 'money_request_invalid_target: shipper has no credit balance'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
  ELSIF p_kind = 'reserve_payout' THEN
    SELECT * INTO v_user FROM "users" WHERE "id" = p_user_id FOR SHARE;
    IF NOT FOUND OR v_user."deleted_at" IS NOT NULL OR v_user."banned_at" IS NOT NULL
      OR v_user."role" NOT IN ('driver', 'shipper')
      OR EXISTS (SELECT 1 FROM "banned_cpfs" WHERE "source_user_id" = p_user_id) THEN
      RAISE EXCEPTION 'money_request_invalid_target: invalid payout user'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF p_amount_cents IS NULL OR p_amount_cents < 1 OR p_amount_cents > 10000 THEN
      RAISE EXCEPTION 'money_request_invalid_target: payout amount out of range'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF v_user."role" = 'driver' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('driver_wallet:' || p_user_id::text, 0));
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('reserve_fund', 0));
    SELECT coalesce(sum("amount_cents"), 0) INTO v_fund FROM "reserve_fund_entries";
    IF p_amount_cents > v_fund THEN
      RAISE EXCEPTION 'money_request_invalid_target: reserve fund insufficient'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    v_amount := p_amount_cents;
  ELSIF p_kind = 'outcome_correction' THEN
    SELECT * INTO v_load FROM "loads" WHERE "id" = p_load_id FOR UPDATE;
    IF NOT FOUND OR v_load."status" <> 'closed' OR v_load."outcome" <> 'unproven_delivery'
      OR v_load."driver_id" IS NULL OR v_load."closed_at" IS NULL
      OR v_load."closed_at" < now() - interval '90 days' THEN
      RAISE EXCEPTION 'money_request_invalid_target: load is not a recent unproven delivery'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    IF EXISTS (SELECT 1 FROM "load_outcome_corrections" WHERE "load_id" = p_load_id) THEN
      RAISE EXCEPTION 'money_request_invalid_target: load already corrected'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT * INTO v_user FROM "users" WHERE "id" = v_load."driver_id" FOR SHARE;
    IF NOT FOUND OR v_user."deleted_at" IS NOT NULL OR v_user."banned_at" IS NOT NULL
      OR EXISTS (SELECT 1 FROM "banned_cpfs" WHERE "source_user_id" = v_load."driver_id") THEN
      RAISE EXCEPTION 'money_request_invalid_target: invalid correction driver'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    PERFORM 1 FROM "pix_charges" WHERE "load_id" = p_load_id FOR SHARE;
    IF EXISTS (
      SELECT 1 FROM "pix_charge_reversals" r
      JOIN "pix_charges" c ON c."id" = r."charge_id"
      WHERE c."load_id" = p_load_id AND r."reason" = 'med'
    ) THEN
      RAISE EXCEPTION 'money_request_invalid_target: load Pix was returned by MED'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    SELECT coalesce(sum(r."amount_cents") FILTER (WHERE r."reason" <> 'med'), 0) INTO v_reversed
      FROM "pix_charge_reversals" r
      JOIN "pix_charges" c ON c."id" = r."charge_id"
      WHERE c."load_id" = p_load_id;
    SELECT coalesce(sum(p."amount_cents"), 0) INTO v_extra
      FROM "pix_payments" p
      JOIN "pix_charges" c ON c."id" = p."charge_id"
      WHERE c."load_id" = p_load_id AND p."disposition" <> 'applied';
    IF v_reversed > v_extra THEN
      RAISE EXCEPTION 'money_request_invalid_target: load Pix was returned'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    v_amount := 700;
  ELSE
    RAISE EXCEPTION 'money_request_invalid_target: unknown kind'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
  END IF;
  IF p_execution THEN
    IF p_kind = 'credit_refund' THEN
      IF p_amount_cents IS NULL OR p_amount_cents < 1 OR p_amount_cents > v_amount THEN
        RAISE EXCEPTION 'money_request_invalid_target: credit amount no longer matches the target'
          USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
      END IF;
      RETURN p_amount_cents;
    END IF;
    IF p_amount_cents IS DISTINCT FROM v_amount THEN
      RAISE EXCEPTION 'money_request_invalid_target: amount no longer matches the target'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    RETURN p_amount_cents;
  END IF;
  RETURN v_amount;
END;
$$;
--> statement-breakpoint
-- A request is created only by an active superadmin, pending, with the target validated and the
-- amount computed here; not_before is 24 h only when exactly one active superadmin exists.
CREATE FUNCTION "guard_money_request_insert"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_now timestamptz := now();
  v_superadmins integer;
  v_amount integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "admins"
    WHERE "id" = NEW."requested_by" AND "role" = 'superadmin' AND "disabled_at" IS NULL
  ) THEN
    RAISE EXCEPTION 'money_request_invalid_requester: requested_by must be an active superadmin'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_requester';
  END IF;
  IF NEW."status" IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'money_request_not_pending: a new money request starts pending'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_not_pending';
  END IF;
  NEW."created_at" := v_now;
  NEW."decided_at" := NULL;
  NEW."decided_by" := NULL;
  NEW."failure_code" := NULL;
  SELECT count(*) INTO v_superadmins
    FROM "admins" WHERE "role" = 'superadmin' AND "disabled_at" IS NULL;
  IF v_superadmins = 1 THEN
    NEW."not_before" := v_now + interval '24 hours';
  ELSE
    NEW."not_before" := NULL;
  END IF;
  v_amount := "validate_money_request_target"(
    NEW."kind", NEW."load_id", NEW."user_id", NEW."payment_end_to_end_id",
    NEW."amount_cents", NEW."decision", false
  );
  NEW."amount_cents" := v_amount;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "money_requests_guard_insert" BEFORE INSERT ON "money_requests"
  FOR EACH ROW EXECUTE FUNCTION "guard_money_request_insert"();
--> statement-breakpoint
CREATE TRIGGER "money_requests_user_active" BEFORE INSERT ON "money_requests"
  FOR EACH ROW EXECUTE FUNCTION "assert_user_active"('user_id');
--> statement-breakpoint
-- A pending request changes once, through the trigger: status, decided_by, decided_at and
-- failure_code; the amount is fixed at request time and never changes.
-- Message prefixes are mapped to 409 responses by the API (money_request_*).
CREATE FUNCTION "guard_money_request_update"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_now timestamptz := now();
  v_amount integer;
BEGIN
  IF OLD."status" <> 'pending' THEN
    RAISE EXCEPTION 'money_request_not_pending: money request is already %', OLD."status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_not_pending';
  END IF;
  IF NEW."status" = 'pending' THEN
    RAISE EXCEPTION 'money_request_not_pending: a pending money request must transition'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_not_pending';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."kind" IS DISTINCT FROM OLD."kind"
    OR NEW."load_id" IS DISTINCT FROM OLD."load_id"
    OR NEW."user_id" IS DISTINCT FROM OLD."user_id"
    OR NEW."payment_end_to_end_id" IS DISTINCT FROM OLD."payment_end_to_end_id"
    OR NEW."decision" IS DISTINCT FROM OLD."decision"
    OR NEW."reason" IS DISTINCT FROM OLD."reason"
    OR NEW."driver_message" IS DISTINCT FROM OLD."driver_message"
    OR NEW."requested_by" IS DISTINCT FROM OLD."requested_by"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
    OR NEW."not_before" IS DISTINCT FROM OLD."not_before"
    OR NEW."amount_cents" IS DISTINCT FROM OLD."amount_cents" THEN
    RAISE EXCEPTION 'money_request_immutable: only the state transition may change a money request'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_immutable';
  END IF;
  NEW."decided_at" := v_now;
  IF NEW."status" = 'failed' THEN
    IF NEW."failure_code" IS NULL THEN
      RAISE EXCEPTION 'money_request_invalid_failure: failed requires failure_code'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_failure';
    END IF;
  ELSIF NEW."failure_code" IS NOT NULL THEN
    RAISE EXCEPTION 'money_request_invalid_failure: failure_code only belongs to failed'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_failure';
  END IF;
  IF NEW."status" <> 'expired' THEN
    IF NEW."decided_by" IS NULL OR NOT EXISTS (
      SELECT 1 FROM "admins"
      WHERE "id" = NEW."decided_by" AND "role" = 'superadmin' AND "disabled_at" IS NULL
    ) THEN
      RAISE EXCEPTION 'money_request_invalid_decider: decided_by must be an active superadmin'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_decider';
    END IF;
  END IF;
  IF NEW."status" IN ('executed', 'failed') THEN
    IF NEW."decided_by" = OLD."requested_by" THEN
      IF OLD."not_before" IS NULL THEN
        RAISE EXCEPTION 'money_request_self_approval: the author cannot approve without a second superadmin'
          USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_self_approval';
      ELSIF v_now < OLD."not_before" THEN
        RAISE EXCEPTION 'money_request_too_early: the author can execute only after not_before'
          USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_too_early';
      END IF;
    END IF;
    IF OLD."created_at" < v_now - interval '7 days' THEN
      RAISE EXCEPTION 'money_request_expired: money request expired after 7 days'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_expired';
    END IF;
  END IF;
  IF NEW."status" = 'executed' THEN
    v_amount := "validate_money_request_target"(
      OLD."kind", OLD."load_id", OLD."user_id", OLD."payment_end_to_end_id",
      NEW."amount_cents", OLD."decision", true
    );
  ELSIF NEW."status" = 'rejected' THEN
    IF NEW."decided_by" = OLD."requested_by" THEN
      RAISE EXCEPTION 'money_request_self_approval: the author cannot reject their own request'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_self_approval';
    END IF;
  ELSIF NEW."status" = 'cancelled' THEN
    NULL;
  ELSIF NEW."status" = 'expired' THEN
    IF NEW."decided_by" IS NOT NULL THEN
      RAISE EXCEPTION 'money_request_invalid_decider: expired has no decider'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_decider';
    END IF;
    IF OLD."created_at" >= v_now - interval '7 days' THEN
      RAISE EXCEPTION 'money_request_too_early: money request does not expire before 7 days'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_too_early';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "money_requests_guard_update" BEFORE UPDATE ON "money_requests"
  FOR EACH ROW EXECUTE FUNCTION "guard_money_request_update"();
--> statement-breakpoint
-- Executing a request writes the money effects in the same transaction (the database writes the
-- ledgers). The service writes the provider-facing pix_charge_reversals row of a refund.
CREATE FUNCTION "apply_money_request"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_role text;
  v_fund bigint;
  v_reserve bigint;
BEGIN
  IF NEW."kind" = 'reward_hold_decision' THEN
    INSERT INTO "reward_hold_decisions" ("load_id", "money_request_id", "decision")
      VALUES (NEW."load_id", NEW."id", NEW."decision");
    IF NEW."decision" = 'forfeit' THEN
      INSERT INTO "driver_wallet_entries" ("driver_id", "kind", "amount_cents", "load_id")
        SELECT l."driver_id", 'reward_forfeit', -e."amount_cents", l."id"
        FROM "loads" l
        JOIN "driver_wallet_entries" e
          ON e."load_id" = l."id" AND e."kind" IN ('reward', 'reward_correction')
        WHERE l."id" = NEW."load_id";
    END IF;
  ELSIF NEW."kind" = 'reserve_payout' THEN
    SELECT "role" INTO v_role FROM "users" WHERE "id" = NEW."user_id";
    IF v_role = 'driver' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('driver_wallet:' || NEW."user_id"::text, 0));
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('reserve_fund', 0));
    SELECT coalesce(sum("amount_cents"), 0) INTO v_fund FROM "reserve_fund_entries";
    IF v_fund < NEW."amount_cents" THEN
      RAISE EXCEPTION 'money_request_invalid_target: reserve fund insufficient'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
    INSERT INTO "reserve_fund_entries" ("load_id", "kind", "money_request_id", "amount_cents")
      VALUES (NULL, 'payout', NEW."id", -NEW."amount_cents"::bigint);
    IF v_role = 'driver' THEN
      INSERT INTO "driver_wallet_entries" ("driver_id", "kind", "amount_cents", "money_request_id")
        VALUES (NEW."user_id", 'reserve_credit', NEW."amount_cents", NEW."id");
    ELSIF v_role = 'shipper' THEN
      INSERT INTO "shipper_credit_entries"
        ("shipper_id", "load_id", "kind", "amount_cents", "money_request_id")
        VALUES (NEW."user_id", NULL, 'reserve_credit', NEW."amount_cents", NEW."id");
    ELSE
      RAISE EXCEPTION 'money_request_invalid_target: payout user has no valid role'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'money_request_invalid_target';
    END IF;
  ELSIF NEW."kind" = 'credit_refund' THEN
    INSERT INTO "shipper_credit_entries"
      ("shipper_id", "load_id", "kind", "amount_cents", "money_request_id")
      SELECT l."shipper_id", l."id", 'refunded', -NEW."amount_cents", NEW."id"
      FROM "loads" l WHERE l."id" = NEW."load_id";
  ELSIF NEW."kind" = 'outcome_correction' THEN
    INSERT INTO "load_outcome_corrections" ("load_id", "money_request_id")
      VALUES (NEW."load_id", NEW."id");
    INSERT INTO "driver_wallet_entries" ("driver_id", "kind", "amount_cents", "load_id")
      SELECT l."driver_id", 'reward_correction', l."driver_reward_cents", l."id"
      FROM "loads" l WHERE l."id" = NEW."load_id";
    PERFORM pg_advisory_xact_lock(hashtextextended('reserve_fund', 0));
    SELECT least(80, 200000 - coalesce(sum("amount_cents"), 0))::bigint INTO v_reserve
      FROM "reserve_fund_entries";
    IF v_reserve > 0 THEN
      INSERT INTO "reserve_fund_entries" ("load_id", "kind", "amount_cents")
        VALUES (NEW."load_id", 'load_completion', v_reserve);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "money_requests_apply" AFTER UPDATE ON "money_requests"
  FOR EACH ROW WHEN (OLD."status" = 'pending' AND NEW."status" = 'executed')
  EXECUTE FUNCTION "apply_money_request"();
--> statement-breakpoint
CREATE TRIGGER "money_requests_no_delete" BEFORE DELETE ON "money_requests"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "money_requests_no_truncate" BEFORE TRUNCATE ON "money_requests"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Reward hold decisions and outcome corrections are append-only and may only be written for the
-- matching executed request.
CREATE FUNCTION "guard_reward_hold_decision_insert"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "money_requests" mr
    WHERE mr."id" = NEW."money_request_id" AND mr."status" = 'executed'
      AND mr."kind" = 'reward_hold_decision' AND mr."load_id" = NEW."load_id"
      AND mr."decision" = NEW."decision"
  ) OR EXISTS (
    SELECT 1 FROM "reward_hold_decisions" WHERE "load_id" = NEW."load_id"
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "reward_hold_decisions_guard" BEFORE INSERT ON "reward_hold_decisions"
  FOR EACH ROW EXECUTE FUNCTION "guard_reward_hold_decision_insert"();
--> statement-breakpoint
CREATE TRIGGER "reward_hold_decisions_append_only" BEFORE UPDATE OR DELETE ON "reward_hold_decisions"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "reward_hold_decisions_no_truncate" BEFORE TRUNCATE ON "reward_hold_decisions"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE FUNCTION "guard_load_outcome_correction_insert"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "money_requests" mr
    WHERE mr."id" = NEW."money_request_id" AND mr."status" = 'executed'
      AND mr."kind" = 'outcome_correction' AND mr."load_id" = NEW."load_id"
  ) OR EXISTS (
    SELECT 1 FROM "load_outcome_corrections" WHERE "load_id" = NEW."load_id"
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "load_outcome_corrections_guard" BEFORE INSERT ON "load_outcome_corrections"
  FOR EACH ROW EXECUTE FUNCTION "guard_load_outcome_correction_insert"();
--> statement-breakpoint
CREATE TRIGGER "load_outcome_corrections_append_only" BEFORE UPDATE OR DELETE ON "load_outcome_corrections"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "load_outcome_corrections_no_truncate" BEFORE TRUNCATE ON "load_outcome_corrections"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Every refund request needs its reversal: a deferred check at COMMIT, because the service writes
-- the reversal after the request executes (it needs the provider's returned end-to-end id).
CREATE FUNCTION "check_money_request_reversal"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_count bigint;
BEGIN
  SELECT count(*) INTO v_count
    FROM "pix_charge_reversals" WHERE "money_request_id" = NEW."id";
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "money_requests_reversal_consistent"
  AFTER UPDATE OF "status" ON "money_requests"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW."status" = 'executed' AND NEW."kind" IN ('pix_refund', 'credit_refund'))
  EXECUTE FUNCTION "check_money_request_reversal"();
--> statement-breakpoint
-- A support reversal needs the matching executed refund request with the same amount (pix_refund:
-- the payment amount of a non-applied payment; credit_refund: the request amount, on the applied
-- payment of the load's charge). Webhook reversals pass through unchanged.
CREATE FUNCTION "guard_pix_charge_reversal"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_request "money_requests"%ROWTYPE;
  v_payment "pix_payments"%ROWTYPE;
  v_reversed bigint;
BEGIN
  IF NEW."origin" <> 'support' THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_request FROM "money_requests" WHERE "id" = NEW."money_request_id";
  IF NOT FOUND OR v_request."status" <> 'executed'
    OR v_request."kind" NOT IN ('pix_refund', 'credit_refund')
    OR NEW."amount_cents" <> v_request."amount_cents" THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  IF v_request."kind" = 'pix_refund' THEN
    IF v_request."payment_end_to_end_id" IS DISTINCT FROM NEW."payment_end_to_end_id" THEN
      RAISE EXCEPTION 'Change rejected by %', TG_NAME
        USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
    END IF;
    SELECT * INTO v_payment FROM "pix_payments"
      WHERE "end_to_end_id" = NEW."payment_end_to_end_id";
    IF NOT FOUND OR v_payment."charge_id" <> NEW."charge_id"
      OR v_payment."amount_cents" <> NEW."amount_cents"
      OR v_payment."disposition" NOT IN ('late', 'duplicate', 'amount_mismatch') THEN
      RAISE EXCEPTION 'Change rejected by %', TG_NAME
        USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
    END IF;
  ELSE
    SELECT p.* INTO v_payment
      FROM "pix_payments" p
      JOIN "pix_charges" c ON c."id" = p."charge_id"
      WHERE p."end_to_end_id" = NEW."payment_end_to_end_id"
        AND c."load_id" = v_request."load_id"
        AND p."disposition" = 'applied';
    IF NOT FOUND OR v_payment."charge_id" <> NEW."charge_id" THEN
      RAISE EXCEPTION 'Change rejected by %', TG_NAME
        USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
    END IF;
    SELECT coalesce(sum("amount_cents"), 0) INTO v_reversed
      FROM "pix_charge_reversals"
      WHERE "charge_id" = NEW."charge_id"
        AND ("payment_end_to_end_id" IS NULL
          OR "payment_end_to_end_id" = NEW."payment_end_to_end_id");
    IF NEW."amount_cents" > v_payment."amount_cents" - v_reversed THEN
      RAISE EXCEPTION 'Change rejected by %', TG_NAME
        USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "pix_charge_reversals_guard" BEFORE INSERT ON "pix_charge_reversals"
  FOR EACH ROW EXECUTE FUNCTION "guard_pix_charge_reversal"();
--> statement-breakpoint
-- Effective release date of a wallet entry: if the load was decided (release or forfeit), the
-- decision date (at most its own date) replaces the hold; otherwise its own date or 7 days after
-- the latest hold of its load, whichever is later. 168 = RULES.REWARD_REVIEW_HOURS in
-- @rastreio/shared. `least`/`greatest` ignore NULLs when there is no decision/hold.
CREATE OR REPLACE FUNCTION "wallet_entry_available_at"(p_load_id uuid, p_available_at timestamptz)
  RETURNS timestamptz LANGUAGE sql STABLE
  SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM "reward_hold_decisions" WHERE "load_id" = p_load_id
  ) THEN least(
    p_available_at,
    (SELECT "created_at" FROM "reward_hold_decisions" WHERE "load_id" = p_load_id)
  )
  ELSE greatest(
    p_available_at,
    (SELECT max("created_at") FROM "reward_holds" WHERE "load_id" = p_load_id)
      + interval '168 hours'
  )
  END;
$$;
--> statement-breakpoint
-- Same function as 0044; the new kinds are guarded against the decision/correction/request that
-- produces them, so they are only writable through the money-request trigger path.
CREATE OR REPLACE FUNCTION "check_wallet_entry"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  valid boolean := false;
  available bigint;
  paying_amount integer;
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
  ELSIF NEW."kind" = 'reward_correction' THEN
    NEW."available_at" := now() + interval '168 hours';
    valid := EXISTS (
      SELECT 1 FROM "load_outcome_corrections" c
      JOIN "loads" l ON l."id" = c."load_id"
      WHERE c."load_id" = NEW."load_id" AND l."driver_id" = NEW."driver_id"
        AND l."status" = 'closed' AND l."outcome" = 'unproven_delivery'
        AND l."driver_reward_cents" = NEW."amount_cents"
    ) AND NOT EXISTS (
      SELECT 1 FROM "driver_wallet_entries"
      WHERE "load_id" = NEW."load_id" AND "kind" = 'reward_correction'
    );
  ELSIF NEW."kind" = 'reward_forfeit' THEN
    SELECT "amount_cents" INTO paying_amount
      FROM "driver_wallet_entries"
      WHERE "load_id" = NEW."load_id" AND "kind" IN ('reward', 'reward_correction');
    valid := FOUND AND NEW."amount_cents" = -paying_amount AND EXISTS (
      SELECT 1 FROM "reward_hold_decisions" d
      JOIN "loads" l ON l."id" = d."load_id"
      WHERE d."load_id" = NEW."load_id" AND d."decision" = 'forfeit'
        AND l."driver_id" = NEW."driver_id"
    );
  ELSIF NEW."kind" = 'reserve_credit' THEN
    valid := EXISTS (
      SELECT 1 FROM "money_requests" mr
      JOIN "users" u ON u."id" = mr."user_id"
      WHERE mr."id" = NEW."money_request_id" AND mr."status" = 'executed'
        AND mr."kind" = 'reserve_payout' AND mr."user_id" = NEW."driver_id"
        AND mr."amount_cents" = NEW."amount_cents" AND u."role" = 'driver'
    ) AND NOT EXISTS (
      SELECT 1 FROM "driver_wallet_entries" WHERE "money_request_id" = NEW."money_request_id"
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
-- Same function as 0010; new kinds: refunded credit and reserve payout to a shipper.
CREATE OR REPLACE FUNCTION "check_credit_entry"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  target record;
  balance integer;
  valid boolean := true;
BEGIN
  IF NEW."load_id" IS NULL THEN
    IF NEW."kind" = 'account_deleted_forfeit' THEN
      SELECT "balance_cents" INTO balance FROM "shipper_credit_balances"
        WHERE "shipper_id" = NEW."shipper_id" FOR UPDATE;
      valid := NEW."amount_cents" = -coalesce(balance, 0);
    ELSIF NEW."kind" = 'reserve_credit' THEN
      valid := EXISTS (
        SELECT 1 FROM "money_requests" mr
        JOIN "users" u ON u."id" = mr."user_id"
        WHERE mr."id" = NEW."money_request_id" AND mr."status" = 'executed'
          AND mr."kind" = 'reserve_payout' AND mr."user_id" = NEW."shipper_id"
          AND mr."amount_cents" = NEW."amount_cents" AND u."role" = 'shipper'
      ) AND NOT EXISTS (
        SELECT 1 FROM "shipper_credit_entries" WHERE "money_request_id" = NEW."money_request_id"
      );
    END IF;
  ELSE
    SELECT "shipper_id", "price_cents", "credit_applied_cents", "status", "outcome" INTO target
      FROM "loads" WHERE "id" = NEW."load_id" FOR SHARE;
    IF FOUND THEN
      valid := NEW."shipper_id" = target."shipper_id" AND CASE
        WHEN NEW."kind" = 'applied_to_load' THEN
          NEW."amount_cents" = -target."credit_applied_cents"
          AND target."status" = 'awaiting_payment'
        WHEN NEW."kind" = 'released_from_load' THEN
          NEW."amount_cents" = target."credit_applied_cents"
          AND target."status" = 'payment_expired'
          AND EXISTS (
            SELECT 1 FROM "shipper_credit_entries"
            WHERE "load_id" = NEW."load_id" AND "kind" = 'applied_to_load'
          )
        WHEN NEW."kind" IN ('cancelled', 'code_expired') THEN
          NEW."amount_cents" = target."price_cents"
          AND target."outcome" IS NOT DISTINCT FROM NEW."kind"
        WHEN NEW."kind" = 'refunded' THEN
          target."status" = 'closed' AND target."outcome" IN ('cancelled', 'code_expired')
          AND EXISTS (
            SELECT 1 FROM "money_requests" mr
            WHERE mr."id" = NEW."money_request_id" AND mr."status" = 'executed'
              AND mr."kind" = 'credit_refund' AND mr."load_id" = NEW."load_id"
              AND mr."amount_cents" = -NEW."amount_cents"
          )
          AND EXISTS (
            SELECT 1 FROM "shipper_credit_entries" e
            WHERE e."load_id" = NEW."load_id" AND e."kind" IN ('cancelled', 'code_expired')
          )
          AND NOT EXISTS (
            SELECT 1 FROM "shipper_credit_entries" e
            WHERE e."load_id" = NEW."load_id" AND e."kind" = 'refunded'
          )
        ELSE true
      END;
    END IF;
  END IF;
  IF valid IS NOT TRUE THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- Same function as 0044 plus payouts (negative, tied to an executed reserve_payout request, never
-- below zero) and the reserve entry of an outcome correction (allowed for a corrected unproven
-- load). The cap of 80 and 200000 = RULES.RESERVE_FUND_CENTS_PER_LOAD and RESERVE_FUND_CAP_CENTS.
CREATE OR REPLACE FUNCTION "check_reserve_fund_entry"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  expected bigint;
  fund_sum bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('reserve_fund', 0));
  IF NEW."kind" = 'payout' THEN
    SELECT coalesce(sum("amount_cents"), 0) INTO fund_sum
      FROM "reserve_fund_entries" WHERE "id" IS DISTINCT FROM NEW."id";
    IF NEW."amount_cents" >= 0 OR fund_sum + NEW."amount_cents" < 0
      OR NOT EXISTS (
        SELECT 1 FROM "money_requests" mr
        WHERE mr."id" = NEW."money_request_id" AND mr."status" = 'executed'
          AND mr."kind" = 'reserve_payout' AND mr."amount_cents" = -NEW."amount_cents"
      )
      OR EXISTS (
        SELECT 1 FROM "reserve_fund_entries"
        WHERE "money_request_id" = NEW."money_request_id" AND "id" IS DISTINCT FROM NEW."id"
      ) THEN
      RAISE EXCEPTION 'Change rejected by %', TG_NAME
        USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
    END IF;
    RETURN NEW;
  END IF;
  -- The new row is not in the table yet (BEFORE INSERT); excluding it keeps the sum unchanged.
  SELECT least(80, 200000 - coalesce(sum("amount_cents"), 0))::bigint INTO expected
    FROM "reserve_fund_entries"
    WHERE "id" IS DISTINCT FROM NEW."id";
  IF NEW."amount_cents" IS DISTINCT FROM expected OR NEW."load_id" IS NULL OR NOT EXISTS (
    SELECT 1 FROM "loads" l
    WHERE l."id" = NEW."load_id" AND l."status" = 'closed'
      AND (
        l."outcome" = 'completed'
        OR (l."outcome" = 'unproven_delivery'
          AND EXISTS (SELECT 1 FROM "load_outcome_corrections" c WHERE c."load_id" = l."id"))
      )
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- Same guards as 0044, now also refusing a new hold once the review has a decision.
CREATE OR REPLACE FUNCTION "guard_reward_hold"() RETURNS trigger LANGUAGE plpgsql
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
  -- A review already decided (part 28) never gets a new hold.
  IF valid AND EXISTS (
    SELECT 1 FROM "reward_hold_decisions" WHERE "load_id" = NEW."load_id"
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
CREATE OR REPLACE FUNCTION "hold_reward_mocked_location"() RETURNS trigger LANGUAGE plpgsql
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
      AND NOT EXISTS (
        SELECT 1 FROM "reward_hold_decisions" WHERE "load_id" = NEW."load_id"
      )
    ON CONFLICT ("load_id", "reason") DO NOTHING;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "hold_reward_pix_returned"() RETURNS trigger LANGUAGE plpgsql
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
      AND NOT EXISTS (
        SELECT 1 FROM "reward_hold_decisions" WHERE "load_id" = "l"."id"
      )
    ON CONFLICT ("load_id", "reason") DO NOTHING;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
-- Every reward decision enqueues one notification to the driver: released or forfeited.
CREATE FUNCTION "notify_reward_decided"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_driver uuid;
  v_kind text;
BEGIN
  SELECT "driver_id" INTO v_driver FROM "loads" WHERE "id" = NEW."load_id";
  IF v_driver IS NOT NULL THEN
    v_kind := CASE WHEN NEW."decision" = 'release' THEN 'reward_released' ELSE 'reward_forfeited' END;
    PERFORM "enqueue_notification"(
      v_driver, v_kind, NEW."load_id", v_kind || ':' || NEW."load_id"::text
    );
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "reward_hold_decisions_notify" AFTER INSERT ON "reward_hold_decisions"
  FOR EACH ROW EXECUTE FUNCTION "notify_reward_decided"();
