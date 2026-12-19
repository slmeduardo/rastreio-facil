CREATE TABLE "banned_installations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"installation_id" uuid NOT NULL,
	"source_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "installation_ban_lifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"installation_id" uuid NOT NULL,
	"lifted_by" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "installation_ban_lifts_reason_length" CHECK (char_length("installation_ban_lifts"."reason") between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "user_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"installation_id" uuid NOT NULL,
	"platform" text,
	"app_version" text,
	"os_version" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_devices_platform_valid" CHECK ("user_devices"."platform" is null or "user_devices"."platform" in ('ios', 'android', 'web')),
	CONSTRAINT "user_devices_app_version_format" CHECK ("user_devices"."app_version" is null or "user_devices"."app_version" ~ '^[0-9A-Za-z.+-]{1,32}$'),
	CONSTRAINT "user_devices_os_version_format" CHECK ("user_devices"."os_version" is null or "user_devices"."os_version" ~ '^[0-9A-Za-z.+-]{1,32}$'),
	CONSTRAINT "user_devices_seen_order" CHECK ("user_devices"."last_seen_at" >= "user_devices"."first_seen_at")
);
--> statement-breakpoint
ALTER TABLE "fraud_flags" DROP CONSTRAINT "fraud_flags_kind_valid";--> statement-breakpoint
ALTER TABLE "banned_installations" ADD CONSTRAINT "banned_installations_source_user_id_users_id_fk" FOREIGN KEY ("source_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installation_ban_lifts" ADD CONSTRAINT "installation_ban_lifts_lifted_by_admins_id_fk" FOREIGN KEY ("lifted_by") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_devices" ADD CONSTRAINT "user_devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "banned_installations_installation_created_idx" ON "banned_installations" USING btree ("installation_id","created_at");--> statement-breakpoint
CREATE INDEX "banned_installations_source_user_idx" ON "banned_installations" USING btree ("source_user_id");--> statement-breakpoint
CREATE INDEX "installation_ban_lifts_installation_created_idx" ON "installation_ban_lifts" USING btree ("installation_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_devices_user_installation_unique" ON "user_devices" USING btree ("user_id","installation_id");--> statement-breakpoint
CREATE INDEX "user_devices_installation_last_seen_idx" ON "user_devices" USING btree ("installation_id","last_seen_at");--> statement-breakpoint
CREATE INDEX "user_devices_last_seen_idx" ON "user_devices" USING btree ("last_seen_at");--> statement-breakpoint
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_kind_valid" CHECK ("fraud_flags"."kind" in ('mocked_location', 'fast_receipt', 'short_trip', 'repeated_pair', 'many_releases', 'shared_device'));--> statement-breakpoint
-- Device info (part 17): devices point to active accounts only; banned installations and their lifts
-- are append-only like banned_cpfs (reuses assert_user_active and reject_change, already pinned by
-- 0042). A ban counts only while the latest ban row is newer than the latest lift.
CREATE TRIGGER "user_devices_user_active" BEFORE INSERT ON "user_devices"
  FOR EACH ROW EXECUTE FUNCTION "assert_user_active"('user_id');
--> statement-breakpoint
CREATE TRIGGER "banned_installations_append_only" BEFORE UPDATE OR DELETE ON "banned_installations"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "banned_installations_no_truncate" BEFORE TRUNCATE ON "banned_installations"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "installation_ban_lifts_append_only" BEFORE UPDATE OR DELETE ON "installation_ban_lifts"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "installation_ban_lifts_no_truncate" BEFORE TRUNCATE ON "installation_ban_lifts"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();