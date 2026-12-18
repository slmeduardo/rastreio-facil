-- Pay on arrival (part 14, ADR 0050; rules 6.4, 7 and 8). A new load ends as completed with any
-- coverage, and the shipper's close or the receipt completes it at once. The wallet triggers of
-- 0022 stay unchanged: a completed load with a driver already credits the reward.

-- The old pending close: the shipper's close waited for the driver's phone to sync or the deadline.
DROP TRIGGER "loads_decision_after_sync" ON "loads";--> statement-breakpoint
DROP FUNCTION "check_decision_after_sync"();--> statement-breakpoint
-- Legacy columns only (part 14): shipper_closed_at can never be set any more, nor points_synced_at.
-- Rows that already have shipper_closed_at keep today's rule (same driver, same value, only in
-- tracking or closed) so a legacy pending load can still be finished.
CREATE OR REPLACE FUNCTION "guard_pending_close"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  valid boolean := true;
BEGIN
  IF OLD."shipper_closed_at" IS NULL THEN
    valid := NEW."shipper_closed_at" IS NULL;
  ELSE
    valid := NEW."shipper_closed_at" IS NOT DISTINCT FROM OLD."shipper_closed_at"
      AND NEW."driver_id" IS NOT DISTINCT FROM OLD."driver_id"
      AND NEW."status" IN ('tracking', 'closed');
  END IF;
  IF OLD."points_synced_at" IS NULL THEN
    valid := valid AND NEW."points_synced_at" IS NULL;
  ELSE
    valid := valid AND NEW."points_synced_at" IS NOT DISTINCT FROM OLD."points_synced_at";
  END IF;
  IF NOT valid THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- Closing a load on arrival: no new low_coverage; the shipper's close comes from tracking, as
-- completed and within the tracking limit; 96 = TRACKING_MAX_HOURS in @rastreio/shared. A new
-- shipper close must still happen by the database clock inside that limit and not before tracking
-- started. A legacy pending load closes at its recorded shipper_closed_at, always as completed by
-- a named closer. Any completed close only comes from tracking and names its closer.
CREATE FUNCTION "check_load_close_on_arrival"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  valid boolean := true;
BEGIN
  IF NEW."outcome" = 'low_coverage' THEN
    valid := false;
  END IF;
  IF OLD."shipper_closed_at" IS NOT NULL THEN
    IF NEW."outcome" IS DISTINCT FROM 'completed' OR NEW."closed_by" IS NULL THEN
      valid := false;
    END IF;
    IF NEW."closed_at" IS DISTINCT FROM OLD."shipper_closed_at" THEN
      valid := false;
    END IF;
  END IF;
  IF NEW."closed_by" = 'shipper' AND NOT coalesce(
    OLD."status" = 'tracking'
    AND OLD."tracking_started_at" IS NOT NULL
    AND NEW."outcome" = 'completed'
    AND NEW."closed_at" <= OLD."tracking_started_at" + interval '96 hours',
    false
  ) THEN
    valid := false;
  END IF;
  IF NEW."closed_by" = 'shipper' AND OLD."shipper_closed_at" IS NULL AND NOT coalesce(
    now() <= OLD."tracking_started_at" + interval '96 hours'
    AND NEW."closed_at" >= OLD."tracking_started_at",
    false
  ) THEN
    valid := false;
  END IF;
  IF NEW."outcome" = 'completed'
    AND (OLD."status" <> 'tracking' OR NEW."closed_by" IS NULL) THEN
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
CREATE TRIGGER "loads_close_on_arrival" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (OLD."status" <> 'closed' AND NEW."status" = 'closed')
  EXECUTE FUNCTION "check_load_close_on_arrival"();
--> statement-breakpoint
-- Coverage is informative only (sections 7 and 8; ADR 0050): a completed load can have any value.
ALTER TABLE "loads" DROP CONSTRAINT "loads_coverage_matches_outcome";--> statement-breakpoint
ALTER TABLE "loads" ADD CONSTRAINT "loads_coverage_matches_outcome" CHECK (("loads"."closed_by" is null) = ("loads"."coverage_percent" is null) and ("loads"."coverage_percent" is null or ("loads"."coverage_percent" between 0 and 100 and coalesce("loads"."outcome" in ('completed', 'low_coverage'), false))));