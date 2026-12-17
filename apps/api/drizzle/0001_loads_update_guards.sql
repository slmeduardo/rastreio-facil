-- UPDATE guards on "loads": one trigger per rule, all sharing reject_change().
-- Each trigger reports its own name as the constraint name (check_violation).
CREATE FUNCTION "reject_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Change rejected by %', TG_NAME
    USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
END;
$$;
--> statement-breakpoint
-- Shipper and amounts are fixed at creation (sections 2 and 8).
CREATE TRIGGER "loads_terms_immutable"
  BEFORE UPDATE ON "loads"
  FOR EACH ROW
  WHEN (
    NEW."shipper_id" IS DISTINCT FROM OLD."shipper_id"
    OR NEW."price_cents" IS DISTINCT FROM OLD."price_cents"
    OR NEW."driver_reward_cents" IS DISTINCT FROM OLD."driver_reward_cents"
    OR NEW."platform_share_cents" IS DISTINCT FROM OLD."platform_share_cents"
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Address edits and driver swaps can only grow (sections 5.4 and 5.6).
CREATE TRIGGER "loads_counters_never_decrease"
  BEFORE UPDATE ON "loads"
  FOR EACH ROW
  WHEN (
    NEW."address_edits" < OLD."address_edits"
    OR NEW."driver_swaps" < OLD."driver_swaps"
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Once tracking has started, its start and the driver never change (sections 5.5, 5.6 and 6.3).
CREATE TRIGGER "loads_tracking_start_immutable"
  BEFORE UPDATE ON "loads"
  FOR EACH ROW
  WHEN (
    OLD."tracking_started_at" IS NOT NULL
    AND (
      NEW."tracking_started_at" IS DISTINCT FROM OLD."tracking_started_at"
      OR NEW."driver_id" IS DISTINCT FROM OLD."driver_id"
    )
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Closed and payment_expired loads keep their final state (section 8).
CREATE TRIGGER "loads_final_state_immutable"
  BEFORE UPDATE ON "loads"
  FOR EACH ROW
  WHEN (
    OLD."status" IN ('closed', 'payment_expired')
    AND (
      NEW."status" IS DISTINCT FROM OLD."status"
      OR NEW."outcome" IS DISTINCT FROM OLD."outcome"
      OR NEW."closed_at" IS DISTINCT FROM OLD."closed_at"
      OR NEW."driver_id" IS DISTINCT FROM OLD."driver_id"
    )
  )
  EXECUTE FUNCTION "reject_change"();
