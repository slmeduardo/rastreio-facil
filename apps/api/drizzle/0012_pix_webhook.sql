CREATE TABLE "pix_charge_reversals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"charge_id" uuid NOT NULL,
	"end_to_end_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"reason" text NOT NULL,
	"origin" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pix_charge_reversals_reason_valid" CHECK ("pix_charge_reversals"."reason" in ('med', 'refund')),
	CONSTRAINT "pix_charge_reversals_origin_valid" CHECK ("pix_charge_reversals"."origin" in ('webhook', 'support')),
	CONSTRAINT "pix_charge_reversals_amount_positive" CHECK ("pix_charge_reversals"."amount_cents" > 0),
	CONSTRAINT "pix_charge_reversals_end_to_end_id_format" CHECK ("pix_charge_reversals"."end_to_end_id" ~ '^[A-Za-z0-9]{1,64}$')
);
--> statement-breakpoint
CREATE TABLE "pix_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"charge_id" uuid NOT NULL,
	"end_to_end_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"disposition" text NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pix_payments_disposition_valid" CHECK ("pix_payments"."disposition" in ('applied', 'late', 'duplicate', 'amount_mismatch')),
	CONSTRAINT "pix_payments_amount_positive" CHECK ("pix_payments"."amount_cents" > 0),
	CONSTRAINT "pix_payments_end_to_end_id_format" CHECK ("pix_payments"."end_to_end_id" ~ '^[A-Za-z0-9]{1,64}$')
);
--> statement-breakpoint
CREATE TABLE "pix_webhook_events" (
	"provider" text NOT NULL,
	"event_id" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pix_webhook_events_pk" PRIMARY KEY("provider","event_id"),
	CONSTRAINT "pix_webhook_events_event_id_length" CHECK (length("pix_webhook_events"."event_id") between 1 and 128)
);
--> statement-breakpoint
ALTER TABLE "pix_charge_reversals" ADD CONSTRAINT "pix_charge_reversals_charge_id_pix_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."pix_charges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pix_payments" ADD CONSTRAINT "pix_payments_charge_id_pix_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."pix_charges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pix_charge_reversals_end_to_end_unique" ON "pix_charge_reversals" USING btree ("end_to_end_id");--> statement-breakpoint
CREATE INDEX "pix_charge_reversals_charge_idx" ON "pix_charge_reversals" USING btree ("charge_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pix_payments_end_to_end_unique" ON "pix_payments" USING btree ("end_to_end_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pix_payments_one_applied_per_charge" ON "pix_payments" USING btree ("charge_id") WHERE "pix_payments"."disposition" = 'applied';--> statement-breakpoint
CREATE INDEX "pix_payments_charge_idx" ON "pix_payments" USING btree ("charge_id");--> statement-breakpoint
CREATE INDEX "pix_webhook_events_received_idx" ON "pix_webhook_events" USING btree ("received_at");