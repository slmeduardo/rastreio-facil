-- Money guards (plan 0019; business rules 2, 3, 4, 8 and 11). Each trigger reports its own name as
-- the constraint name (check_violation). Reuses reject_change() (0001) and assert_user_active() (0008).
-- Reads of another table lock the row (FOR SHARE), so they wait for a write in progress and then see
-- the committed version.
--
-- Limits: pg_trigger_depth() does not stop a direct write made from inside another trigger, and no
-- guard stops the owner of the tables, which is the role the API uses today. Separating the API role
-- from the migration owner is a prerequisite of the first deploy (docs/MVP.md).

-- Retention of the financial records [A CONFIRMAR]. Changing it takes a new migration.
CREATE FUNCTION "financial_retention"() RETURNS interval LANGUAGE sql IMMUTABLE AS $$
  SELECT interval '5 years'
$$;
--> statement-breakpoint
CREATE TRIGGER "loads_shipper_active" BEFORE INSERT ON "loads" FOR EACH ROW
  EXECUTE FUNCTION "assert_user_active"('shipper_id');
--> statement-breakpoint
CREATE TRIGGER "loads_payment_terms_immutable" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    NEW."create_request_id" IS DISTINCT FROM OLD."create_request_id"
    OR NEW."credit_applied_cents" IS DISTINCT FROM OLD."credit_applied_cents"
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- A paid load means received money (rules 2.3 and 5.1). Checked at COMMIT, because the load is
-- inserted before its charge and its credit entry.
CREATE FUNCTION "check_load_payment"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  current_load "loads"%ROWTYPE;
  charge_status text;
  valid boolean := true;
BEGIN
  -- Re-read: the row may have changed after the event.
  SELECT * INTO current_load FROM "loads" WHERE "id" = NEW."id";
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF current_load."credit_applied_cents" > 0 THEN
    valid := EXISTS (
      SELECT 1 FROM "shipper_credit_entries"
      WHERE "load_id" = current_load."id" AND "kind" = 'applied_to_load'
    );
  END IF;
  IF valid AND current_load."credit_applied_cents" < current_load."price_cents" THEN
    SELECT "status" INTO charge_status FROM "pix_charges"
      WHERE "load_id" = current_load."id" FOR SHARE;
    valid := FOUND AND (
      current_load."status" IN ('awaiting_payment', 'payment_expired') OR charge_status = 'paid'
    );
  END IF;
  IF NOT valid THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "loads_payment_consistent"
  AFTER INSERT OR UPDATE OF "status" ON "loads"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "check_load_payment"();
--> statement-breakpoint
-- The Pix part is exactly what the credit did not cover, of a load still waiting for payment.
-- An unknown load is left to the FK.
CREATE FUNCTION "check_pix_charge"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target record;
BEGIN
  SELECT "price_cents", "credit_applied_cents", "status" INTO target
    FROM "loads" WHERE "id" = NEW."load_id" FOR SHARE;
  IF FOUND AND (
    NEW."base_cents" IS DISTINCT FROM target."price_cents" - target."credit_applied_cents"
    OR target."status" <> 'awaiting_payment'
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "pix_charges_matches_load" BEFORE INSERT ON "pix_charges" FOR EACH ROW
  EXECUTE FUNCTION "check_pix_charge"();
--> statement-breakpoint
-- Same logic as assert_user_active(), reaching the user through the load.
CREATE FUNCTION "assert_load_shipper_active"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  removed timestamptz;
BEGIN
  SELECT u."deleted_at" INTO removed
    FROM "loads" l JOIN "users" u ON u."id" = l."shipper_id"
    WHERE l."id" = NEW."load_id" FOR SHARE OF u;
  IF FOUND AND removed IS NOT NULL THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "pix_charges_shipper_active" BEFORE INSERT ON "pix_charges" FOR EACH ROW
  EXECUTE FUNCTION "assert_load_shipper_active"();
--> statement-breakpoint
-- The terms are fixed at creation; the provider's answer is written once.
CREATE TRIGGER "pix_charges_terms_immutable" BEFORE UPDATE ON "pix_charges" FOR EACH ROW
  WHEN (
    NEW."load_id" IS DISTINCT FROM OLD."load_id"
    OR NEW."provider" IS DISTINCT FROM OLD."provider"
    OR NEW."base_cents" IS DISTINCT FROM OLD."base_cents"
    OR NEW."fee_cents" IS DISTINCT FROM OLD."fee_cents"
    OR NEW."total_cents" IS DISTINCT FROM OLD."total_cents"
    OR NEW."expires_at" IS DISTINCT FROM OLD."expires_at"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
    OR (OLD."provider_charge_id" IS NOT NULL
      AND NEW."provider_charge_id" IS DISTINCT FROM OLD."provider_charge_id")
    OR (OLD."copy_paste_code" IS NOT NULL
      AND NEW."copy_paste_code" IS DISTINCT FROM OLD."copy_paste_code")
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "pix_charges_final_state_immutable" BEFORE UPDATE ON "pix_charges" FOR EACH ROW
  WHEN (
    OLD."status" IN ('paid', 'expired', 'failed')
    AND (
      NEW."status" IS DISTINCT FROM OLD."status"
      OR NEW."paid_at" IS DISTINCT FROM OLD."paid_at"
    )
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- A Pix paid after the load expired goes to support; it never reopens the load (rule 4.2).
CREATE FUNCTION "check_pix_charge_payable"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  load_status text;
BEGIN
  SELECT "status" INTO load_status FROM "loads" WHERE "id" = NEW."load_id" FOR SHARE;
  IF load_status IS DISTINCT FROM 'awaiting_payment' THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "pix_charges_paid_requires_open_load" BEFORE UPDATE ON "pix_charges" FOR EACH ROW
  WHEN (NEW."status" = 'paid' AND OLD."status" <> 'paid')
  EXECUTE FUNCTION "check_pix_charge_payable"();
--> statement-breakpoint
CREATE FUNCTION "guard_pix_charge_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" IN ('paid', 'expired', 'failed')
    AND coalesce(OLD."paid_at", OLD."expires_at") < now() - "financial_retention"() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Change rejected by %', TG_NAME
    USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "pix_charges_retention" BEFORE DELETE ON "pix_charges" FOR EACH ROW
  EXECUTE FUNCTION "guard_pix_charge_delete"();
--> statement-breakpoint
-- Row triggers do not fire on TRUNCATE (also reached through TRUNCATE loads CASCADE).
CREATE TRIGGER "pix_charges_no_truncate" BEFORE TRUNCATE ON "pix_charges" FOR EACH STATEMENT
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- The ledger only grows: a correction is a new entry (rule 8).
CREATE TRIGGER "shipper_credit_entries_append_only" BEFORE UPDATE ON "shipper_credit_entries"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Each amount is the one the load (or, for the forfeit, the balance) says (rules 2.2, 2.3 and 4.3).
-- Unknown kinds, a wrong load/kind pair and unknown loads are left to the checks and the FK.
CREATE FUNCTION "check_credit_entry"() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER "shipper_credit_entries_matches_load" BEFORE INSERT ON "shipper_credit_entries"
  FOR EACH ROW EXECUTE FUNCTION "check_credit_entry"();
--> statement-breakpoint
CREATE TRIGGER "shipper_credit_entries_shipper_active" BEFORE INSERT ON "shipper_credit_entries"
  FOR EACH ROW EXECUTE FUNCTION "assert_user_active"('shipper_id');
--> statement-breakpoint
-- Two statements on purpose: in INSERT ... ON CONFLICT DO UPDATE the non-negative check also applies
-- to the proposed row, so every negative entry would be refused. The UPDATE locks the balance row,
-- and the check decides on the resulting balance.
CREATE FUNCTION "apply_credit_entry"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "shipper_credit_balances" ("shipper_id", "balance_cents")
    VALUES (NEW."shipper_id", 0) ON CONFLICT ("shipper_id") DO NOTHING;
  UPDATE "shipper_credit_balances"
    SET "balance_cents" = "balance_cents" + NEW."amount_cents", "updated_at" = now()
    WHERE "shipper_id" = NEW."shipper_id";
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "shipper_credit_entries_apply" AFTER INSERT ON "shipper_credit_entries"
  FOR EACH ROW EXECUTE FUNCTION "apply_credit_entry"();
--> statement-breakpoint
CREATE FUNCTION "guard_credit_entry_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  balance integer;
BEGIN
  SELECT "balance_cents" INTO balance FROM "shipper_credit_balances"
    WHERE "shipper_id" = OLD."shipper_id" FOR SHARE;
  IF coalesce(balance, 0) = 0 AND (
    SELECT max("created_at") FROM "shipper_credit_entries" WHERE "shipper_id" = OLD."shipper_id"
  ) < now() - "financial_retention"() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Change rejected by %', TG_NAME
    USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "shipper_credit_entries_retention" BEFORE DELETE ON "shipper_credit_entries"
  FOR EACH ROW EXECUTE FUNCTION "guard_credit_entry_delete"();
--> statement-breakpoint
-- A ledger leaves whole, so "balance = sum of the entries" keeps holding (rule 11).
CREATE FUNCTION "check_whole_ledger_removed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "shipper_credit_entries" e JOIN removed r ON r."shipper_id" = e."shipper_id"
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "shipper_credit_entries_whole_ledger" AFTER DELETE ON "shipper_credit_entries"
  REFERENCING OLD TABLE AS removed
  FOR EACH STATEMENT EXECUTE FUNCTION "check_whole_ledger_removed"();
--> statement-breakpoint
CREATE TRIGGER "shipper_credit_entries_no_truncate" BEFORE TRUNCATE ON "shipper_credit_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- The balance changes only inside the ledger trigger (depth 2; a direct statement is depth 1).
-- A zeroed balance with no entry left may be deleted (retention).
CREATE FUNCTION "guard_credit_balance_write"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."balance_cents" = 0 AND NOT EXISTS (
      SELECT 1 FROM "shipper_credit_entries" WHERE "shipper_id" = OLD."shipper_id"
    ) THEN
      RETURN OLD;
    END IF;
  ELSIF pg_trigger_depth() >= 2 THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Change rejected by %', TG_NAME
    USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "shipper_credit_balances_via_entries"
  BEFORE INSERT OR UPDATE OR DELETE ON "shipper_credit_balances"
  FOR EACH ROW EXECUTE FUNCTION "guard_credit_balance_write"();
--> statement-breakpoint
CREATE TRIGGER "shipper_credit_balances_no_truncate" BEFORE TRUNCATE ON "shipper_credit_balances"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
