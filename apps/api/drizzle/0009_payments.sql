CREATE TABLE "pix_charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"load_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_charge_id" text,
	"base_cents" integer NOT NULL,
	"fee_cents" integer NOT NULL,
	"total_cents" integer NOT NULL,
	"copy_paste_code" text,
	"status" text DEFAULT 'creating' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pix_charges_provider_valid" CHECK ("pix_charges"."provider" in ('fake')),
	CONSTRAINT "pix_charges_status_valid" CHECK ("pix_charges"."status" in ('creating', 'pending', 'paid', 'expired', 'failed')),
	CONSTRAINT "pix_charges_amounts_valid" CHECK ("pix_charges"."base_cents" > 0 and "pix_charges"."fee_cents" >= 0 and "pix_charges"."total_cents" = "pix_charges"."base_cents" + "pix_charges"."fee_cents"),
	CONSTRAINT "pix_charges_issued_pair" CHECK (("pix_charges"."provider_charge_id" is null) = ("pix_charges"."copy_paste_code" is null)),
	CONSTRAINT "pix_charges_issued_matches_status" CHECK (("pix_charges"."status" <> 'creating' or "pix_charges"."provider_charge_id" is null) and ("pix_charges"."status" not in ('pending', 'paid') or "pix_charges"."provider_charge_id" is not null)),
	CONSTRAINT "pix_charges_paid_at_matches_status" CHECK (("pix_charges"."status" = 'paid') = ("pix_charges"."paid_at" is not null)),
	CONSTRAINT "pix_charges_expires_after_created" CHECK ("pix_charges"."expires_at" > "pix_charges"."created_at"),
	CONSTRAINT "pix_charges_provider_charge_id_length" CHECK (length("pix_charges"."provider_charge_id") between 1 and 128),
	CONSTRAINT "pix_charges_copy_paste_length" CHECK (length("pix_charges"."copy_paste_code") between 1 and 1024)
);
--> statement-breakpoint
CREATE TABLE "shipper_credit_balances" (
	"shipper_id" uuid PRIMARY KEY NOT NULL,
	"balance_cents" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipper_credit_balances_non_negative" CHECK ("shipper_credit_balances"."balance_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shipper_credit_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shipper_id" uuid NOT NULL,
	"load_id" uuid,
	"kind" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipper_credit_entries_kind_valid" CHECK ("shipper_credit_entries"."kind" in ('cancelled', 'code_expired', 'applied_to_load', 'released_from_load', 'account_deleted_forfeit')),
	CONSTRAINT "shipper_credit_entries_sign_matches_kind" CHECK ("shipper_credit_entries"."amount_cents" <> 0 and ("shipper_credit_entries"."kind" in ('applied_to_load', 'account_deleted_forfeit')) = ("shipper_credit_entries"."amount_cents" < 0)),
	CONSTRAINT "shipper_credit_entries_load_matches_kind" CHECK (("shipper_credit_entries"."kind" = 'account_deleted_forfeit') = ("shipper_credit_entries"."load_id" is null))
);
--> statement-breakpoint
DROP INDEX "loads_shipper_idx";--> statement-breakpoint
ALTER TABLE "loads" ADD COLUMN "credit_applied_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "loads" ADD COLUMN "create_request_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "pix_charges" ADD CONSTRAINT "pix_charges_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipper_credit_balances" ADD CONSTRAINT "shipper_credit_balances_shipper_id_users_id_fk" FOREIGN KEY ("shipper_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" ADD CONSTRAINT "shipper_credit_entries_shipper_id_users_id_fk" FOREIGN KEY ("shipper_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipper_credit_entries" ADD CONSTRAINT "shipper_credit_entries_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pix_charges_load_unique" ON "pix_charges" USING btree ("load_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pix_charges_provider_charge_unique" ON "pix_charges" USING btree ("provider","provider_charge_id");--> statement-breakpoint
CREATE INDEX "pix_charges_open_expires_idx" ON "pix_charges" USING btree ("expires_at") WHERE "pix_charges"."status" in ('creating', 'pending');--> statement-breakpoint
CREATE UNIQUE INDEX "shipper_credit_entries_load_kind_unique" ON "shipper_credit_entries" USING btree ("load_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "shipper_credit_entries_one_origin_per_load" ON "shipper_credit_entries" USING btree ("load_id") WHERE "shipper_credit_entries"."kind" in ('cancelled', 'code_expired');--> statement-breakpoint
CREATE UNIQUE INDEX "shipper_credit_entries_one_forfeit_per_shipper" ON "shipper_credit_entries" USING btree ("shipper_id") WHERE "shipper_credit_entries"."kind" = 'account_deleted_forfeit';--> statement-breakpoint
CREATE INDEX "shipper_credit_entries_shipper_idx" ON "shipper_credit_entries" USING btree ("shipper_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "loads_shipper_create_request_unique" ON "loads" USING btree ("shipper_id","create_request_id");--> statement-breakpoint
CREATE INDEX "loads_shipper_created_idx" ON "loads" USING btree ("shipper_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "loads_shipper_awaiting_payment_idx" ON "loads" USING btree ("shipper_id") WHERE "loads"."status" = 'awaiting_payment';--> statement-breakpoint
ALTER TABLE "loads" ADD CONSTRAINT "loads_credit_applied_valid" CHECK ("loads"."credit_applied_cents" between 0 and "loads"."price_cents");