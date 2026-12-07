-- Guards of the received payments and reversals (plan 0022; business rules 4.2 and 11): they only
-- grow, and leave after the financial retention. Reuses reject_change() (0001) and
-- financial_retention() (0010).
CREATE TRIGGER "pix_payments_append_only" BEFORE UPDATE ON "pix_payments" FOR EACH ROW
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "pix_payments_no_truncate" BEFORE TRUNCATE ON "pix_payments" FOR EACH STATEMENT
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "pix_charge_reversals_append_only" BEFORE UPDATE ON "pix_charge_reversals"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "pix_charge_reversals_no_truncate" BEFORE TRUNCATE ON "pix_charge_reversals"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "pix_payments_retention" BEFORE DELETE ON "pix_payments" FOR EACH ROW
  WHEN (OLD."created_at" >= now() - "financial_retention"())
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "pix_charge_reversals_retention" BEFORE DELETE ON "pix_charge_reversals" FOR EACH ROW
  WHEN (OLD."created_at" >= now() - "financial_retention"())
  EXECUTE FUNCTION "reject_change"();
