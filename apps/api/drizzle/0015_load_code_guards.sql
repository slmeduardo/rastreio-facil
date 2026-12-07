-- Driver link guards (plan 0025; rules 3, 5.2, 5.3 and 5.6). Reuses reject_change() (0001) and
-- assert_user_active() (0008). The first driver wins by the row locks of the code and of the load;
-- one active load per driver is loads_one_active_per_driver (0000).
CREATE TRIGGER "loads_driver_active" BEFORE INSERT OR UPDATE OF "driver_id" ON "loads"
  FOR EACH ROW EXECUTE FUNCTION "assert_user_active"('driver_id');
--> statement-breakpoint
CREATE TRIGGER "load_codes_used_by_active" BEFORE INSERT OR UPDATE OF "used_by" ON "load_codes"
  FOR EACH ROW EXECUTE FUNCTION "assert_user_active"('used_by');
--> statement-breakpoint
-- A linked load never goes straight to another driver: a swap releases it first (rule 5.6).
CREATE TRIGGER "loads_driver_never_replaced" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."driver_id" IS NOT NULL AND NEW."driver_id" IS NOT NULL
    AND NEW."driver_id" <> OLD."driver_id"
  )
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Single use: a code that left `active` never changes again.
CREATE TRIGGER "load_codes_final_state_immutable" BEFORE UPDATE ON "load_codes" FOR EACH ROW
  WHEN (OLD."status" <> 'active' AND NEW IS DISTINCT FROM OLD)
  EXECUTE FUNCTION "reject_change"();
