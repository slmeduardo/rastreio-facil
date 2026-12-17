-- Tracking limit guards (plan 0031; rule 6.4). Reuses reject_change() (0001).
-- 96 = TRACKING_MAX_HOURS and 192 = TRACKING_MAX_HOURS + UNPROVEN_SYNC_HOURS in @rastreio/shared.

-- Unproven only after the sync window, so a receipt taken in time can still arrive.
CREATE TRIGGER "loads_unproven_after_window" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."status" <> 'closed' AND NEW."outcome" = 'unproven_delivery'
    AND OLD."tracking_started_at" > now() - interval '192 hours'
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- The shipper's confirmation only counts within the maximum tracking.
CREATE TRIGGER "loads_close_within_limit" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."shipper_closed_at" IS NULL AND NEW."shipper_closed_at" IS NOT NULL
    AND OLD."tracking_started_at" < now() - interval '96 hours'
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- So does the receipt photo.
CREATE FUNCTION "check_receipt_within_limit"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "loads"
    WHERE "id" = NEW."load_id" AND NEW."taken_at" > "tracking_started_at" + interval '96 hours'
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "delivery_receipts_within_limit" BEFORE INSERT ON "delivery_receipts"
  FOR EACH ROW EXECUTE FUNCTION "check_receipt_within_limit"();
