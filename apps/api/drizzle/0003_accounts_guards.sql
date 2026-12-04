-- One account has one role, forever (section 3): no route changes it and the database refuses a
-- manual UPDATE too. Email and password hash stay mutable (account deletion anonymizes them, 0005).
-- Reuses reject_change() from 0001, which reports the trigger name as the constraint name.
CREATE TRIGGER "users_role_immutable"
  BEFORE UPDATE ON "users"
  FOR EACH ROW
  WHEN (NEW."role" IS DISTINCT FROM OLD."role")
  EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- An acceptance of the terms is proof and never changes (section 13); a new version is a new row.
-- DELETE stays allowed until plan 0005 decides.
CREATE TRIGGER "terms_acceptances_immutable"
  BEFORE UPDATE ON "terms_acceptances"
  FOR EACH ROW
  EXECUTE FUNCTION "reject_change"();
