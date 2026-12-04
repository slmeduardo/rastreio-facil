CREATE TABLE "load_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"load_id" uuid NOT NULL,
	"code" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"used_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "load_codes_status_valid" CHECK ("load_codes"."status" in ('active', 'used', 'revoked', 'expired')),
	CONSTRAINT "load_codes_format" CHECK ("load_codes"."code" ~ '^[2-9A-HJKMNP-Z]{12}$'),
	CONSTRAINT "load_codes_use_complete" CHECK (("load_codes"."used_at" is null) = ("load_codes"."used_by" is null)),
	CONSTRAINT "load_codes_use_matches_status" CHECK (("load_codes"."status" <> 'active' or "load_codes"."used_at" is null) and ("load_codes"."status" <> 'used' or "load_codes"."used_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "loads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shipper_id" uuid NOT NULL,
	"driver_id" uuid,
	"status" text DEFAULT 'awaiting_payment' NOT NULL,
	"outcome" text,
	"price_cents" integer NOT NULL,
	"driver_reward_cents" integer NOT NULL,
	"platform_share_cents" integer NOT NULL,
	"pickup_address" text NOT NULL,
	"pickup_lat" double precision NOT NULL,
	"pickup_lng" double precision NOT NULL,
	"dropoff_address" text NOT NULL,
	"dropoff_lat" double precision NOT NULL,
	"dropoff_lng" double precision NOT NULL,
	"address_edits" integer DEFAULT 0 NOT NULL,
	"driver_swaps" integer DEFAULT 0 NOT NULL,
	"paid_at" timestamp with time zone,
	"tracking_started_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loads_status_valid" CHECK ("loads"."status" in ('awaiting_payment', 'payment_expired', 'paid', 'linked', 'tracking', 'closed')),
	CONSTRAINT "loads_outcome_valid" CHECK ("loads"."outcome" in ('completed', 'cancelled', 'code_expired', 'low_coverage', 'unproven_delivery')),
	CONSTRAINT "loads_split_matches_price" CHECK ("loads"."driver_reward_cents" + "loads"."platform_share_cents" = "loads"."price_cents"),
	CONSTRAINT "loads_amounts_non_negative" CHECK ("loads"."price_cents" > 0 and "loads"."driver_reward_cents" >= 0 and "loads"."platform_share_cents" >= 0),
	CONSTRAINT "loads_address_edits_limit" CHECK ("loads"."address_edits" between 0 and 2),
	CONSTRAINT "loads_driver_swaps_limit" CHECK ("loads"."driver_swaps" between 0 and 1),
	CONSTRAINT "loads_coordinates_valid" CHECK ("loads"."pickup_lat" between -90 and 90 and "loads"."pickup_lng" between -180 and 180 and "loads"."dropoff_lat" between -90 and 90 and "loads"."dropoff_lng" between -180 and 180),
	CONSTRAINT "loads_paid_at_matches_status" CHECK (("loads"."status" in ('awaiting_payment', 'payment_expired')) = ("loads"."paid_at" is null)),
	CONSTRAINT "loads_closed_iff_closed_at" CHECK (("loads"."status" = 'closed') = ("loads"."closed_at" is not null)),
	CONSTRAINT "loads_outcome_iff_closed" CHECK (("loads"."status" = 'closed') = ("loads"."outcome" is not null)),
	CONSTRAINT "loads_driver_matches_status" CHECK ("loads"."status" = 'closed' or ("loads"."status" in ('linked', 'tracking')) = ("loads"."driver_id" is not null)),
	CONSTRAINT "loads_tracking_start_matches_status" CHECK ("loads"."status" = 'closed' or ("loads"."status" = 'tracking') = ("loads"."tracking_started_at" is not null)),
	CONSTRAINT "loads_tracked_has_driver" CHECK ("loads"."tracking_started_at" is null or "loads"."driver_id" is not null),
	CONSTRAINT "loads_outcome_matches_tracking" CHECK ("loads"."outcome" is null or ("loads"."outcome" in ('cancelled', 'code_expired')) = ("loads"."tracking_started_at" is null))
);
--> statement-breakpoint
CREATE TABLE "tracking_points" (
	"load_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"accuracy_meters" real,
	"is_mocked" boolean DEFAULT false NOT NULL,
	CONSTRAINT "tracking_points_load_recorded_pk" PRIMARY KEY("load_id","recorded_at"),
	CONSTRAINT "tracking_points_coordinates_valid" CHECK ("tracking_points"."lat" between -90 and 90 and "tracking_points"."lng" between -180 and 180),
	CONSTRAINT "tracking_points_accuracy_non_negative" CHECK ("tracking_points"."accuracy_meters" is null or ("tracking_points"."accuracy_meters" >= 0 and "tracking_points"."accuracy_meters" < 'Infinity'))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text NOT NULL,
	"email_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_role_valid" CHECK ("users"."role" in ('shipper', 'driver')),
	CONSTRAINT "users_email_lowercase" CHECK ("users"."email" = lower("users"."email"))
);
--> statement-breakpoint
ALTER TABLE "load_codes" ADD CONSTRAINT "load_codes_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "load_codes" ADD CONSTRAINT "load_codes_used_by_users_id_fk" FOREIGN KEY ("used_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loads" ADD CONSTRAINT "loads_shipper_id_users_id_fk" FOREIGN KEY ("shipper_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loads" ADD CONSTRAINT "loads_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracking_points" ADD CONSTRAINT "tracking_points_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "load_codes_code_unique" ON "load_codes" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "load_codes_one_active_per_load" ON "load_codes" USING btree ("load_id") WHERE "load_codes"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "loads_one_active_per_driver" ON "loads" USING btree ("driver_id") WHERE "loads"."status" in ('linked', 'tracking');--> statement-breakpoint
CREATE INDEX "loads_shipper_idx" ON "loads" USING btree ("shipper_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email");