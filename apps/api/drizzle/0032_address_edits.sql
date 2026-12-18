CREATE TABLE "load_address_edits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"load_id" uuid NOT NULL,
	"field" text NOT NULL,
	"from_address" text NOT NULL,
	"from_lat" double precision NOT NULL,
	"from_lng" double precision NOT NULL,
	"to_address" text NOT NULL,
	"to_lat" double precision NOT NULL,
	"to_lng" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "load_address_edits_field_valid" CHECK ("load_address_edits"."field" in ('pickup', 'dropoff')),
	CONSTRAINT "load_address_edits_coordinates_valid" CHECK ("load_address_edits"."from_lat" between -90 and 90 and "load_address_edits"."from_lng" between -180 and 180 and "load_address_edits"."to_lat" between -90 and 90 and "load_address_edits"."to_lng" between -180 and 180)
);
--> statement-breakpoint
ALTER TABLE "load_address_edits" ADD CONSTRAINT "load_address_edits_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "load_address_edits_load_idx" ON "load_address_edits" USING btree ("load_id","created_at");--> statement-breakpoint
-- Address corrections (section 5.4): the history only grows; rows leave with the load's retention.
CREATE TRIGGER "load_address_edits_append_only" BEFORE UPDATE OR DELETE ON "load_address_edits"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "load_address_edits_no_truncate" BEFORE TRUNCATE ON "load_address_edits"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- A new address only in paid/linked, without changing the status, and always with address_edits + 1;
-- address_edits never changes without an address change. Closed loads keep their addresses, except
-- the retention/account-deletion anonymization of both points (sentinel "anonymized", 0/0).
CREATE FUNCTION "check_load_address_edit"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  address_changed boolean :=
    NEW."pickup_address" IS DISTINCT FROM OLD."pickup_address"
    OR NEW."pickup_lat" IS DISTINCT FROM OLD."pickup_lat"
    OR NEW."pickup_lng" IS DISTINCT FROM OLD."pickup_lng"
    OR NEW."dropoff_address" IS DISTINCT FROM OLD."dropoff_address"
    OR NEW."dropoff_lat" IS DISTINCT FROM OLD."dropoff_lat"
    OR NEW."dropoff_lng" IS DISTINCT FROM OLD."dropoff_lng";
  edits_changed boolean := NEW."address_edits" IS DISTINCT FROM OLD."address_edits";
  anonymized boolean :=
    OLD."status" = 'closed'
    AND NEW."status" = 'closed'
    AND NEW."address_edits" = OLD."address_edits"
    AND NEW."pickup_address" = 'anonymized'
    AND NEW."dropoff_address" = 'anonymized'
    AND NEW."pickup_lat" = 0
    AND NEW."pickup_lng" = 0
    AND NEW."dropoff_lat" = 0
    AND NEW."dropoff_lng" = 0;
BEGIN
  IF address_changed AND NOT anonymized THEN
    IF NOT coalesce(
      OLD."status" IN ('paid', 'linked')
      AND NEW."status" = OLD."status"
      AND NEW."address_edits" = OLD."address_edits" + 1,
      false
    ) THEN
      RAISE EXCEPTION 'Change rejected by %', TG_NAME
        USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
    END IF;
  ELSIF edits_changed THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "loads_address_edit_guard" BEFORE UPDATE ON "loads"
  FOR EACH ROW
  WHEN (
    NEW."pickup_address" IS DISTINCT FROM OLD."pickup_address"
    OR NEW."pickup_lat" IS DISTINCT FROM OLD."pickup_lat"
    OR NEW."pickup_lng" IS DISTINCT FROM OLD."pickup_lng"
    OR NEW."dropoff_address" IS DISTINCT FROM OLD."dropoff_address"
    OR NEW."dropoff_lat" IS DISTINCT FROM OLD."dropoff_lat"
    OR NEW."dropoff_lng" IS DISTINCT FROM OLD."dropoff_lng"
    OR (
      NEW."address_edits" IS DISTINCT FROM OLD."address_edits"
      AND NEW."address_edits" > OLD."address_edits"
    )
  )
  EXECUTE FUNCTION "check_load_address_edit"();
