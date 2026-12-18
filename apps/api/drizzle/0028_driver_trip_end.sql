ALTER TABLE "load_codes" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "load_codes" ADD COLUMN "revoked_by" text;--> statement-breakpoint
ALTER TABLE "loads" ADD COLUMN "interrupted_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "load_codes_driver_revoked_idx" ON "load_codes" USING btree ("used_by") WHERE "load_codes"."status" = 'revoked';--> statement-breakpoint
ALTER TABLE "load_codes" ADD CONSTRAINT "load_codes_revoked_by_valid" CHECK ("load_codes"."revoked_by" is null or "load_codes"."revoked_by" in ('shipper', 'driver', 'idle'));--> statement-breakpoint
ALTER TABLE "load_codes" ADD CONSTRAINT "load_codes_revoked_fields_together" CHECK (("load_codes"."revoked_at" is null) = ("load_codes"."revoked_by" is null));--> statement-breakpoint
ALTER TABLE "load_codes" ADD CONSTRAINT "load_codes_revoked_matches_status" CHECK ("load_codes"."revoked_at" is null or "load_codes"."status" = 'revoked');--> statement-breakpoint
ALTER TABLE "loads" ADD CONSTRAINT "loads_interrupted_is_unproven" CHECK ("loads"."interrupted_at" is null or ("loads"."status" = 'closed' and "loads"."outcome" = 'unproven_delivery' and "loads"."tracking_started_at" is not null and "loads"."shipper_closed_at" is null and "loads"."closed_at" = "loads"."interrupted_at"));--> statement-breakpoint
-- Unproven only after the sync window, so a receipt taken in time can still arrive; the driver
-- interrupt closes as unproven at any time (decision 0053).
DROP TRIGGER "loads_unproven_after_window" ON "loads";--> statement-breakpoint
-- 96 = TRACKING_MAX_HOURS and 192 = TRACKING_MAX_HOURS + UNPROVEN_SYNC_HOURS in @rastreio/shared.
CREATE TRIGGER "loads_unproven_after_window" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."status" <> 'closed' AND NEW."outcome" = 'unproven_delivery'
    AND OLD."tracking_started_at" > now() - interval '192 hours'
    AND NEW."interrupted_at" IS NULL
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- The driver's interrupt is written only when the load closes; a load closed by the deadline keeps
-- interrupted_at null forever (decision 0053).
CREATE TRIGGER "loads_interrupted_immutable" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."status" = 'closed'
    AND NEW."interrupted_at" IS DISTINCT FROM OLD."interrupted_at"
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Once recorded, who revoked a code and when never change (section 5.6).
CREATE TRIGGER "load_codes_revoked_immutable" BEFORE UPDATE ON "load_codes" FOR EACH ROW
  WHEN (
    (OLD."revoked_at" IS NOT NULL OR OLD."revoked_by" IS NOT NULL)
    AND (
      NEW."revoked_at" IS DISTINCT FROM OLD."revoked_at"
      OR NEW."revoked_by" IS DISTINCT FROM OLD."revoked_by"
    )
  )
  EXECUTE FUNCTION "reject_change"();