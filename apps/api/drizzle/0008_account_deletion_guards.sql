-- A deleted account is final: no UPDATE brings it back or changes it (section 3; plan 0008).
-- DELETE stays allowed (the purge of plan 0017). Reuses reject_change() from 0001.
CREATE TRIGGER "users_deleted_final" BEFORE UPDATE ON "users" FOR EACH ROW
  WHEN (OLD."deleted_at" IS NOT NULL) EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- Nothing new may point to a deleted account (plan 0008, decision 9). TG_ARGV[0] names the FK column.
-- FOR SHARE, not a plain read: it waits for the FOR UPDATE of a deletion in progress and then, in
-- READ COMMITTED, re-reads the committed row (a plain read would see the old version without waiting,
-- and the FK check, which never conflicts with the anonymizing UPDATE, would let the row in).
-- An unknown id is left to the FK (23503).
CREATE FUNCTION "assert_user_active"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  removed timestamptz;
BEGIN
  IF target IS NULL THEN RETURN NEW; END IF;
  SELECT "deleted_at" INTO removed FROM "users" WHERE "id" = target FOR SHARE;
  IF FOUND AND removed IS NOT NULL THEN
    RAISE EXCEPTION 'Change rejected by %', TG_NAME
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "sessions_user_active" BEFORE INSERT ON "sessions" FOR EACH ROW
  EXECUTE FUNCTION "assert_user_active"('user_id');
--> statement-breakpoint
CREATE TRIGGER "email_tokens_user_active" BEFORE INSERT ON "email_tokens" FOR EACH ROW
  EXECUTE FUNCTION "assert_user_active"('user_id');
