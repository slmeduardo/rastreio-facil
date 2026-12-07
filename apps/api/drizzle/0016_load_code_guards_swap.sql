-- Narrows two triggers of 0015 to what the driver swap needs (rule 5.6): a used code can still be
-- revoked, and a tracked load stays under loads_tracking_start_immutable (0001).
CREATE OR REPLACE TRIGGER "loads_driver_never_replaced" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."status" = 'linked' AND NEW."driver_id" IS NOT NULL
    AND NEW."driver_id" <> OLD."driver_id"
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Single use: a code that left `active` never comes back, nor changes its load, text or use.
CREATE OR REPLACE TRIGGER "load_codes_final_state_immutable" BEFORE UPDATE ON "load_codes"
  FOR EACH ROW
  WHEN (
    OLD."status" <> 'active' AND (
      (NEW."status" <> OLD."status" AND NOT (OLD."status" = 'used' AND NEW."status" = 'revoked'))
      OR NEW."load_id" IS DISTINCT FROM OLD."load_id"
      OR NEW."code" IS DISTINCT FROM OLD."code"
      OR NEW."used_by" IS DISTINCT FROM OLD."used_by"
      OR NEW."used_at" IS DISTINCT FROM OLD."used_at"
    )
  )
  EXECUTE FUNCTION "reject_change"();
