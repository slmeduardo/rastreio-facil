-- The migrator runs every pending migration in one transaction: wait at most 5 s for each lock
-- instead of holding the queries that arrive meanwhile (STACK.md, "Tabelas grandes").
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "auth_throttles" DROP CONSTRAINT "auth_throttles_scope_valid";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "auth_throttles" ADD CONSTRAINT "auth_throttles_scope_valid" CHECK ("auth_throttles"."scope" in ('login_ip', 'login_email_ip', 'login_email', 'signup_ip', 'reset_request_ip', 'reset_request_email', 'verify_request_email', 'reset_confirm_ip', 'verify_confirm_ip', 'delete_account_email'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_deleted_anonymized" CHECK ("users"."deleted_at" is null or ("users"."email" = 'deleted-' || "users"."id"::text || '@invalid' and "users"."password_hash" = '!' and "users"."email_verified_at" is null and "users"."password_changed_at" is null));