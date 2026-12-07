ALTER TABLE "loads" ADD COLUMN "shipper_closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "loads" ADD COLUMN "points_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "loads" ADD CONSTRAINT "loads_sync_after_shipper_close" CHECK ("loads"."points_synced_at" is null or "loads"."shipper_closed_at" is not null);