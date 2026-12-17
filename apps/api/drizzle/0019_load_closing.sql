CREATE TABLE "delivery_receipts" (
	"load_id" uuid PRIMARY KEY NOT NULL,
	"driver_id" uuid NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"is_mocked" boolean DEFAULT false NOT NULL,
	"storage_key" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_receipts_coordinates_valid" CHECK ("delivery_receipts"."lat" between -90 and 90 and "delivery_receipts"."lng" between -180 and 180),
	CONSTRAINT "delivery_receipts_size_valid" CHECK ("delivery_receipts"."size_bytes" > 0)
);
--> statement-breakpoint
ALTER TABLE "loads" ADD COLUMN "closed_by" text;--> statement-breakpoint
ALTER TABLE "loads" ADD COLUMN "coverage_percent" integer;--> statement-breakpoint
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_receipts_storage_key_unique" ON "delivery_receipts" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "delivery_receipts_driver_idx" ON "delivery_receipts" USING btree ("driver_id");--> statement-breakpoint
ALTER TABLE "loads" ADD CONSTRAINT "loads_closed_by_valid" CHECK ("loads"."closed_by" in ('receipt', 'shipper'));--> statement-breakpoint
ALTER TABLE "loads" ADD CONSTRAINT "loads_coverage_matches_outcome" CHECK (("loads"."closed_by" is null) = ("loads"."coverage_percent" is null) and ("loads"."coverage_percent" is null or ("loads"."coverage_percent" between 0 and 100 and coalesce("loads"."outcome" in ('completed', 'low_coverage'), false) and ("loads"."outcome" = 'completed') = ("loads"."coverage_percent" >= 70))));