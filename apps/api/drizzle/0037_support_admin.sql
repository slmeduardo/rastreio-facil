CREATE TABLE "admin_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"reason" text,
	"before" jsonb,
	"after" jsonb,
	CONSTRAINT "admin_actions_action_length" CHECK (char_length("admin_actions"."action") between 1 and 100),
	CONSTRAINT "admin_actions_reason_length" CHECK ("admin_actions"."reason" is null or char_length("admin_actions"."reason") between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "admin_login_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_login_codes_code_hash_format" CHECK ("admin_login_codes"."code_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "admin_login_codes_expires_after_created" CHECK ("admin_login_codes"."expires_at" > "admin_login_codes"."created_at"),
	CONSTRAINT "admin_login_codes_attempts_valid" CHECK ("admin_login_codes"."attempts" between 0 and 5)
);
--> statement-breakpoint
CREATE TABLE "admin_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip" text NOT NULL,
	CONSTRAINT "admin_sessions_token_hash_format" CHECK ("admin_sessions"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "admin_sessions_expires_after_created" CHECK ("admin_sessions"."expires_at" > "admin_sessions"."created_at")
);
--> statement-breakpoint
CREATE TABLE "admins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"disabled_at" timestamp with time zone,
	CONSTRAINT "admins_role_valid" CHECK ("admins"."role" in ('superadmin', 'support')),
	CONSTRAINT "admins_email_lowercase" CHECK ("admins"."email" = lower("admins"."email"))
);
--> statement-breakpoint
ALTER TABLE "auth_throttles" DROP CONSTRAINT "auth_throttles_scope_valid";--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_login_codes" ADD CONSTRAINT "admin_login_codes_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_actions_at_idx" ON "admin_actions" USING btree ("at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "admin_actions_admin_idx" ON "admin_actions" USING btree ("admin_id");--> statement-breakpoint
CREATE INDEX "admin_login_codes_admin_idx" ON "admin_login_codes" USING btree ("admin_id");--> statement-breakpoint
CREATE INDEX "admin_login_codes_expires_idx" ON "admin_login_codes" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "admin_sessions_token_hash_unique" ON "admin_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "admin_sessions_admin_idx" ON "admin_sessions" USING btree ("admin_id");--> statement-breakpoint
CREATE UNIQUE INDEX "admins_email_unique" ON "admins" USING btree ("email");--> statement-breakpoint
ALTER TABLE "auth_throttles" ADD CONSTRAINT "auth_throttles_scope_valid" CHECK ("auth_throttles"."scope" in ('login_ip', 'login_email_ip', 'login_email', 'signup_ip', 'reset_request_ip', 'reset_request_email', 'verify_request_email', 'reset_confirm_ip', 'verify_confirm_ip', 'delete_account_email', 'link_code_email', 'tracking_points_email', 'wallet_password_email', 'export_account_email', 'admin_login_ip', 'admin_login_email', 'admin_verify_ip'));--> statement-breakpoint
-- Support panel audit log (part 12; rule 12). Reuses reject_change() from 0001: no UPDATE, DELETE
-- or TRUNCATE ever changes a recorded action.
CREATE TRIGGER "admin_actions_append_only" BEFORE UPDATE OR DELETE ON "admin_actions"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "admin_actions_no_truncate" BEFORE TRUNCATE ON "admin_actions"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
