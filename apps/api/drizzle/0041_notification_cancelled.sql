ALTER TABLE "notification_outbox" DROP CONSTRAINT "notification_outbox_kind_valid";--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_kind_valid" CHECK ("notification_outbox"."kind" in ('driver_linked', 'tracking_started', 'load_completed', 'reward_pending', 'load_unproven', 'load_cancelled', 'address_edited', 'driver_released', 'reward_available'));--> statement-breakpoint
-- Closed as cancelled with a linked driver: the driver learns the shipper cancelled the load and
-- the code no longer works. Cancelling a paid load without a driver notifies no driver.
CREATE OR REPLACE FUNCTION "notify_load_closed"() RETURNS trigger LANGUAGE plpgsql AS $$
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
  ELSIF NEW."outcome" = 'cancelled' THEN
    IF NEW."driver_id" IS NOT NULL THEN
      PERFORM "enqueue_notification"(
        NEW."driver_id", 'load_cancelled', NEW."id",
        'load_cancelled:' || NEW."id"::text || ':' || NEW."driver_id"::text
      );
    END IF;
  END IF;
  RETURN NULL;
END;
$$;