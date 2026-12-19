CREATE TABLE "notification_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"load_id" uuid,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "notification_outbox_kind_valid" CHECK ("notification_outbox"."kind" in ('driver_linked', 'tracking_started', 'load_completed', 'reward_pending', 'load_unproven', 'address_edited', 'driver_released', 'reward_available')),
	CONSTRAINT "notification_outbox_status_valid" CHECK ("notification_outbox"."status" in ('pending', 'sent', 'failed')),
	CONSTRAINT "notification_outbox_dedupe_key_length" CHECK (char_length("notification_outbox"."dedupe_key") between 1 and 200),
	CONSTRAINT "notification_outbox_attempts_valid" CHECK ("notification_outbox"."attempts" between 0 and 5),
	CONSTRAINT "notification_outbox_sent_at_matches_status" CHECK (("notification_outbox"."status" = 'sent') = ("notification_outbox"."sent_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notify_by_email" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_outbox_dedupe_key_unique" ON "notification_outbox" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "notification_outbox_due_idx" ON "notification_outbox" USING btree ("next_attempt_at","created_at") WHERE "notification_outbox"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "notification_outbox_created_at_idx" ON "notification_outbox" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "notification_outbox_user_idx" ON "notification_outbox" USING btree ("user_id");--> statement-breakpoint
-- Notification outbox guards (part 08): the event columns never change; pending goes to sent or
-- failed, or stays pending with one more attempt (retry backoff); sent and failed are final.
CREATE FUNCTION "guard_notification_outbox"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."user_id" IS DISTINCT FROM OLD."user_id"
    OR NEW."kind" IS DISTINCT FROM OLD."kind"
    OR NEW."load_id" IS DISTINCT FROM OLD."load_id"
    OR NEW."dedupe_key" IS DISTINCT FROM OLD."dedupe_key"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  IF OLD."status" <> 'pending' THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  IF NOT (
    (NEW."status" = 'sent' AND NEW."attempts" = OLD."attempts")
    OR (NEW."status" = 'failed' AND NEW."attempts" IN (OLD."attempts", OLD."attempts" + 1)
      AND NEW."attempts" <= 5)
    OR (NEW."status" = 'pending' AND NEW."attempts" = OLD."attempts" + 1
      AND NEW."attempts" <= 5)
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "notification_outbox_guard" BEFORE UPDATE ON "notification_outbox"
  FOR EACH ROW EXECUTE FUNCTION "guard_notification_outbox"();
--> statement-breakpoint
-- Enqueues one notification; the unique dedupe_key makes a repeated event a no-op.
CREATE FUNCTION "enqueue_notification"(
  p_user_id uuid, p_kind text, p_load_id uuid, p_dedupe_key text
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "notification_outbox" ("user_id", "kind", "load_id", "dedupe_key")
    VALUES (p_user_id, p_kind, p_load_id, p_dedupe_key)
    ON CONFLICT ("dedupe_key") DO NOTHING;
END;
$$;
--> statement-breakpoint
-- Paid -> linked: the shipper learns a driver took the load. The swap count is part of the key, so
-- the driver who links after a swap (section 5.6) notifies again.
CREATE FUNCTION "notify_driver_linked"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "enqueue_notification"(
    NEW."shipper_id", 'driver_linked', NEW."id",
    'driver_linked:' || NEW."id"::text || ':' || NEW."shipper_id"::text || ':'
      || NEW."driver_swaps"::text
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "loads_notify_driver_linked" AFTER UPDATE ON "loads" FOR EACH ROW
  WHEN (OLD."status" = 'paid' AND NEW."status" = 'linked')
  EXECUTE FUNCTION "notify_driver_linked"();
--> statement-breakpoint
-- Linked -> tracking: the shipper learns tracking started.
CREATE FUNCTION "notify_tracking_started"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "enqueue_notification"(
    NEW."shipper_id", 'tracking_started', NEW."id",
    'tracking_started:' || NEW."id"::text || ':' || NEW."shipper_id"::text
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "loads_notify_tracking_started" AFTER UPDATE ON "loads" FOR EACH ROW
  WHEN (OLD."status" = 'linked' AND NEW."status" = 'tracking')
  EXECUTE FUNCTION "notify_tracking_started"();
--> statement-breakpoint
-- Closed as completed: the shipper learns it arrived; the driver learns the reward is on its way.
-- Closed as unproven_delivery: the shipper learns it ended without proof.
CREATE FUNCTION "notify_load_closed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."outcome" = 'completed' THEN
    PERFORM "enqueue_notification"(
      NEW."shipper_id", 'load_completed', NEW."id",
      'load_completed:' || NEW."id"::text || ':' || NEW."shipper_id"::text
    );
    IF NEW."driver_id" IS NOT NULL THEN
      PERFORM "enqueue_notification"(
        NEW."driver_id", 'reward_pending', NEW."id",
        'reward_pending:' || NEW."id"::text || ':' || NEW."driver_id"::text
      );
    END IF;
  ELSIF NEW."outcome" = 'unproven_delivery' THEN
    PERFORM "enqueue_notification"(
      NEW."shipper_id", 'load_unproven', NEW."id",
      'load_unproven:' || NEW."id"::text || ':' || NEW."shipper_id"::text
    );
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "loads_notify_load_closed" AFTER UPDATE ON "loads" FOR EACH ROW
  WHEN (OLD."status" <> 'closed' AND NEW."status" = 'closed')
  EXECUTE FUNCTION "notify_load_closed"();
--> statement-breakpoint
-- Address correction: one notification per request (rows of one request share created_at) to the
-- linked driver; corrections while no driver is linked do not notify.
CREATE FUNCTION "notify_address_edited"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  linked_driver uuid;
BEGIN
  SELECT "driver_id" INTO linked_driver FROM "loads" WHERE "id" = NEW."load_id";
  IF linked_driver IS NOT NULL THEN
    PERFORM "enqueue_notification"(
      linked_driver, 'address_edited', NEW."load_id",
      'address_edited:' || NEW."load_id"::text || ':' || linked_driver::text || ':'
        || NEW."created_at"::text
    );
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "load_address_edits_notify" AFTER INSERT ON "load_address_edits" FOR EACH ROW
  EXECUTE FUNCTION "notify_address_edited"();
--> statement-breakpoint
-- The shipper releases the linked driver: the driver learns the load is gone.
CREATE FUNCTION "notify_driver_released"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "enqueue_notification"(
    NEW."used_by", 'driver_released', NEW."load_id",
    'driver_released:' || NEW."load_id"::text || ':' || NEW."used_by"::text
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "load_codes_notify_driver_released" AFTER UPDATE ON "load_codes" FOR EACH ROW
  WHEN (
    OLD."status" <> 'revoked' AND NEW."status" = 'revoked'
    AND NEW."revoked_by" = 'shipper' AND NEW."used_by" IS NOT NULL
  )
  EXECUTE FUNCTION "notify_driver_released"();