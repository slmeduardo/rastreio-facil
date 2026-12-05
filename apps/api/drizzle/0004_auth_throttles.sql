CREATE TABLE "auth_throttles" (
	"scope" text NOT NULL,
	"key_hash" text NOT NULL,
	"attempts" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "auth_throttles_pk" PRIMARY KEY("scope","key_hash"),
	CONSTRAINT "auth_throttles_scope_valid" CHECK ("auth_throttles"."scope" in ('login_ip', 'login_email_ip', 'login_email', 'signup_ip')),
	CONSTRAINT "auth_throttles_key_hash_format" CHECK ("auth_throttles"."key_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "auth_throttles_attempts_valid" CHECK ("auth_throttles"."attempts" >= 1)
);
--> statement-breakpoint
CREATE INDEX "auth_throttles_expires_idx" ON "auth_throttles" USING btree ("expires_at");