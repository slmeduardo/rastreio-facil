CREATE TABLE "driver_payout_profiles" (
	"driver_id" uuid PRIMARY KEY NOT NULL,
	"cpf" text NOT NULL,
	"pix_key_type" text,
	"pix_key" text,
	"pix_key_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "driver_payout_profiles_cpf_format" CHECK ("driver_payout_profiles"."cpf" ~ '^[0-9]{11}$'),
	CONSTRAINT "driver_payout_profiles_key_type_valid" CHECK ("driver_payout_profiles"."pix_key_type" in ('cpf', 'email', 'phone', 'random')),
	CONSTRAINT "driver_payout_profiles_key_length" CHECK (length("driver_payout_profiles"."pix_key") between 1 and 140),
	CONSTRAINT "driver_payout_profiles_key_complete" CHECK (("driver_payout_profiles"."pix_key" is null) = ("driver_payout_profiles"."pix_key_type" is null) and ("driver_payout_profiles"."pix_key" is null) = ("driver_payout_profiles"."pix_key_changed_at" is null))
);
--> statement-breakpoint
CREATE TABLE "driver_wallet_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"driver_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"load_id" uuid,
	"withdrawal_id" uuid,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "driver_wallet_entries_kind_valid" CHECK ("driver_wallet_entries"."kind" in ('reward', 'withdrawal', 'withdrawal_reversal', 'account_deleted_forfeit')),
	CONSTRAINT "driver_wallet_entries_sign_matches_kind" CHECK ("driver_wallet_entries"."amount_cents" <> 0 and ("driver_wallet_entries"."kind" in ('withdrawal', 'account_deleted_forfeit')) = ("driver_wallet_entries"."amount_cents" < 0)),
	CONSTRAINT "driver_wallet_entries_origin_matches_kind" CHECK (("driver_wallet_entries"."kind" = 'reward') = ("driver_wallet_entries"."load_id" is not null) and ("driver_wallet_entries"."kind" in ('withdrawal', 'withdrawal_reversal')) = ("driver_wallet_entries"."withdrawal_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "withdrawals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"driver_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"fee_cents" integer NOT NULL,
	"status" text DEFAULT 'processing' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "withdrawals_provider_valid" CHECK ("withdrawals"."provider" in ('fake')),
	CONSTRAINT "withdrawals_status_valid" CHECK ("withdrawals"."status" in ('processing', 'paid', 'failed')),
	CONSTRAINT "withdrawals_amounts_valid" CHECK ("withdrawals"."fee_cents" >= 0 and "withdrawals"."amount_cents" > "withdrawals"."fee_cents"),
	CONSTRAINT "withdrawals_settled_matches_status" CHECK (("withdrawals"."status" = 'processing') = ("withdrawals"."settled_at" is null))
);
--> statement-breakpoint
ALTER TABLE "auth_throttles" DROP CONSTRAINT "auth_throttles_scope_valid";--> statement-breakpoint
ALTER TABLE "driver_payout_profiles" ADD CONSTRAINT "driver_payout_profiles_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" ADD CONSTRAINT "driver_wallet_entries_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" ADD CONSTRAINT "driver_wallet_entries_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "driver_wallet_entries" ADD CONSTRAINT "driver_wallet_entries_withdrawal_id_withdrawals_id_fk" FOREIGN KEY ("withdrawal_id") REFERENCES "public"."withdrawals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_driver_id_users_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "driver_payout_profiles_cpf_unique" ON "driver_payout_profiles" USING btree ("cpf") WHERE "driver_payout_profiles"."pix_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "driver_wallet_entries_load_unique" ON "driver_wallet_entries" USING btree ("load_id");--> statement-breakpoint
CREATE UNIQUE INDEX "driver_wallet_entries_withdrawal_kind_unique" ON "driver_wallet_entries" USING btree ("withdrawal_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "driver_wallet_entries_one_forfeit_per_driver" ON "driver_wallet_entries" USING btree ("driver_id") WHERE "driver_wallet_entries"."kind" = 'account_deleted_forfeit';--> statement-breakpoint
CREATE INDEX "driver_wallet_entries_driver_idx" ON "driver_wallet_entries" USING btree ("driver_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawals_driver_request_unique" ON "withdrawals" USING btree ("driver_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawals_one_processing_per_driver" ON "withdrawals" USING btree ("driver_id") WHERE "withdrawals"."status" = 'processing';--> statement-breakpoint
ALTER TABLE "auth_throttles" ADD CONSTRAINT "auth_throttles_scope_valid" CHECK ("auth_throttles"."scope" in ('login_ip', 'login_email_ip', 'login_email', 'signup_ip', 'reset_request_ip', 'reset_request_email', 'verify_request_email', 'reset_confirm_ip', 'verify_confirm_ip', 'delete_account_email', 'link_code_email', 'tracking_points_email', 'wallet_password_email'));