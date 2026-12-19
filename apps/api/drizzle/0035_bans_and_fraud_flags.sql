CREATE TABLE "banned_cpfs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cpf_hash" text NOT NULL,
	"source_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "banned_cpfs_hash_format" CHECK ("banned_cpfs"."cpf_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "fraud_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"load_id" uuid,
	"user_id" uuid,
	"other_user_id" uuid,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fraud_flags_kind_valid" CHECK ("fraud_flags"."kind" in ('mocked_location', 'fast_receipt', 'short_trip', 'repeated_pair', 'many_releases')),
	CONSTRAINT "fraud_flags_dedupe_key_length" CHECK (char_length("fraud_flags"."dedupe_key") between 1 and 200),
	CONSTRAINT "fraud_flags_load_matches_kind" CHECK (("fraud_flags"."kind" in ('mocked_location', 'fast_receipt', 'short_trip')) = ("fraud_flags"."load_id" is not null)),
	CONSTRAINT "fraud_flags_other_user_matches_kind" CHECK (("fraud_flags"."kind" = 'repeated_pair') = ("fraud_flags"."other_user_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "banned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ban_reason" text;--> statement-breakpoint
ALTER TABLE "banned_cpfs" ADD CONSTRAINT "banned_cpfs_source_user_id_users_id_fk" FOREIGN KEY ("source_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_other_user_id_users_id_fk" FOREIGN KEY ("other_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "banned_cpfs_cpf_hash_unique" ON "banned_cpfs" USING btree ("cpf_hash");--> statement-breakpoint
CREATE INDEX "banned_cpfs_source_user_idx" ON "banned_cpfs" USING btree ("source_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fraud_flags_dedupe_key_unique" ON "fraud_flags" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "fraud_flags_created_at_idx" ON "fraud_flags" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "fraud_flags_user_idx" ON "fraud_flags" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_ban_complete" CHECK (("users"."banned_at" is null) = ("users"."ban_reason" is null));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_ban_reason_length" CHECK ("users"."ban_reason" is null or char_length("users"."ban_reason") between 1 and 500);--> statement-breakpoint
-- Bans and fraud signals (part 09; rule 11). Reuses reject_change() from 0001. Once an
-- account is banned, banned_at and ban_reason cannot be cleared or changed (an unban needs a future
-- support flow with its own migration). The other users guards (role, anonymization) still apply.
CREATE FUNCTION "check_user_ban_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."banned_at" IS NOT NULL AND (
    NEW."banned_at" IS DISTINCT FROM OLD."banned_at"
    OR NEW."ban_reason" IS DISTINCT FROM OLD."ban_reason"
  ) THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "users_ban_immutable" BEFORE UPDATE ON "users"
  FOR EACH ROW EXECUTE FUNCTION "check_user_ban_update"();
--> statement-breakpoint
CREATE TRIGGER "banned_cpfs_append_only" BEFORE UPDATE OR DELETE ON "banned_cpfs"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "banned_cpfs_no_truncate" BEFORE TRUNCATE ON "banned_cpfs"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "fraud_flags_append_only" BEFORE UPDATE OR DELETE ON "fraud_flags"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "fraud_flags_no_truncate" BEFORE TRUNCATE ON "fraud_flags"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
