-- Pending close guards (plan 0030b; rules 6.4, 7 and 8). The shipper's close ends the load at once;
-- the outcome waits for the driver's phone to sync or for the deadline.

-- The close is stamped once by the database clock (so the deadline cannot be backdated), only during
-- tracking; from then on the load keeps its driver and can only be closed.
CREATE FUNCTION "guard_pending_close"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  valid boolean := true;
BEGIN
  IF OLD."shipper_closed_at" IS NULL THEN
    IF NEW."shipper_closed_at" IS NOT NULL THEN
      valid := OLD."status" = 'tracking' AND NEW."status" = 'tracking';
      -- Milliseconds, so the application can copy it into "closed_at" exactly.
      NEW."shipper_closed_at" := date_trunc('milliseconds', clock_timestamp());
    END IF;
  ELSE
    valid := NEW."shipper_closed_at" IS NOT DISTINCT FROM OLD."shipper_closed_at"
      AND NEW."driver_id" IS NOT DISTINCT FROM OLD."driver_id"
      AND NEW."status" IN ('tracking', 'closed');
  END IF;
  IF OLD."points_synced_at" IS NOT NULL THEN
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
CREATE TRIGGER "loads_pending_close" BEFORE UPDATE ON "loads" FOR EACH ROW
  EXECUTE FUNCTION "guard_pending_close"();
--> statement-breakpoint
-- A load the shipper closed is judged only after the sync or the deadline, ends no later than that
-- close, and is always judged by its coverage. 96 = SYNC_DEADLINE_HOURS in @rastreio/shared.
CREATE FUNCTION "check_decision_after_sync"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT coalesce(
    NEW."shipper_closed_at" IS NOT NULL
    AND NEW."outcome" IN ('completed', 'low_coverage')
    AND (
      NEW."points_synced_at" IS NOT NULL
      OR NEW."shipper_closed_at" <= now() - interval '96 hours'
    )
    AND CASE NEW."closed_by"
      WHEN 'shipper' THEN NEW."closed_at" = NEW."shipper_closed_at"
      WHEN 'receipt' THEN NEW."closed_at" <= NEW."shipper_closed_at"
    END,
    false
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "loads_decision_after_sync" AFTER UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."status" <> 'closed' AND NEW."status" = 'closed'
    AND (NEW."shipper_closed_at" IS NOT NULL OR NEW."closed_by" = 'shipper')
  )
  EXECUTE FUNCTION "check_decision_after_sync"();
