ALTER TABLE "auth_throttles" DROP CONSTRAINT "auth_throttles_scope_valid";--> statement-breakpoint
ALTER TABLE "delivery_receipts" ADD COLUMN "photo_deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "auth_throttles" ADD CONSTRAINT "auth_throttles_scope_valid" CHECK ("auth_throttles"."scope" in ('login_ip', 'login_email_ip', 'login_email', 'signup_ip', 'reset_request_ip', 'reset_request_email', 'verify_request_email', 'reset_confirm_ip', 'verify_confirm_ip', 'delete_account_email', 'link_code_email', 'tracking_points_email', 'wallet_password_email', 'export_account_email'));--> statement-breakpoint
-- Receipt photo retention (rule 13; 90 = RULES.RECEIPT_PHOTO_RETENTION_DAYS in @rastreio/shared).
-- A receipt is immutable except that `photo_deleted_at` may be set once, from NULL to a value, and
-- only after the load ended at least 90 days ago. Clearing or changing it afterwards is rejected.
DROP TRIGGER "delivery_receipts_immutable" ON "delivery_receipts";--> statement-breakpoint
CREATE FUNCTION "check_delivery_receipt_update"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target record;
BEGIN
  IF OLD."photo_deleted_at" IS NOT NULL
    OR NEW."photo_deleted_at" IS NULL
    OR NEW."load_id" IS DISTINCT FROM OLD."load_id"
    OR NEW."driver_id" IS DISTINCT FROM OLD."driver_id"
    OR NEW."taken_at" IS DISTINCT FROM OLD."taken_at"
    OR NEW."lat" IS DISTINCT FROM OLD."lat"
    OR NEW."lng" IS DISTINCT FROM OLD."lng"
    OR NEW."is_mocked" IS DISTINCT FROM OLD."is_mocked"
    OR NEW."storage_key" IS DISTINCT FROM OLD."storage_key"
    OR NEW."size_bytes" IS DISTINCT FROM OLD."size_bytes"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
  THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  SELECT "closed_at" INTO target
    FROM "loads" WHERE "id" = NEW."load_id" FOR SHARE;
  IF NOT FOUND OR target."closed_at" IS NULL
    OR target."closed_at" > now() - interval '90 days'
  THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "delivery_receipts_immutable" BEFORE UPDATE ON "delivery_receipts"
  FOR EACH ROW EXECUTE FUNCTION "check_delivery_receipt_update"();
