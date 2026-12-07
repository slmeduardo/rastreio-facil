-- Closing guards (plan 0028; rules 6.4, 7 and 8). Reuses reject_change() (0001) and
-- assert_user_active() (0008). One outcome per load is loads_final_state_immutable (0001); credit
-- only for `cancelled` and `code_expired` is shipper_credit_entries_matches_load (0010).
CREATE TRIGGER "delivery_receipts_driver_active" BEFORE INSERT ON "delivery_receipts"
  FOR EACH ROW EXECUTE FUNCTION "assert_user_active"('driver_id');
--> statement-breakpoint
-- Only the driver of a load in tracking delivers its receipt. An unknown load is left to the FK.
CREATE FUNCTION "check_delivery_receipt"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target record;
BEGIN
  SELECT "status", "driver_id" INTO target FROM "loads" WHERE "id" = NEW."load_id" FOR SHARE;
  IF FOUND AND (target."status" <> 'tracking' OR target."driver_id" IS DISTINCT FROM NEW."driver_id")
  THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "delivery_receipts_matches_load" BEFORE INSERT ON "delivery_receipts"
  FOR EACH ROW EXECUTE FUNCTION "check_delivery_receipt"();
--> statement-breakpoint
CREATE TRIGGER "delivery_receipts_immutable" BEFORE UPDATE ON "delivery_receipts"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- A tracked load is only judged by its coverage after a receipt or the shipper's confirmation.
CREATE FUNCTION "check_load_closing"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."closed_by" IS NULL OR (
    NEW."closed_by" = 'receipt'
    AND NOT EXISTS (SELECT 1 FROM "delivery_receipts" WHERE "load_id" = NEW."id")
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "loads_closing_evidence" AFTER UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."status" = 'tracking' AND NEW."status" = 'closed'
    AND NEW."outcome" IN ('completed', 'low_coverage')
  )
  EXECUTE FUNCTION "check_load_closing"();
--> statement-breakpoint
CREATE TRIGGER "loads_closing_immutable" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."status" = 'closed'
    AND (
      NEW."closed_by" IS DISTINCT FROM OLD."closed_by"
      OR NEW."coverage_percent" IS DISTINCT FROM OLD."coverage_percent"
    )
  )
  EXECUTE FUNCTION "reject_change"();
