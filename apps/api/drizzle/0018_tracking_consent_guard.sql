-- The recorded location consent is proof (plan 0026; section 6.3): written once, never changed.
CREATE TRIGGER "loads_tracking_consent_immutable" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    OLD."tracking_consent_at" IS NOT NULL
    AND (
      NEW."tracking_consent_at" IS DISTINCT FROM OLD."tracking_consent_at"
      OR NEW."tracking_consent_version" IS DISTINCT FROM OLD."tracking_consent_version"
    )
  )
  EXECUTE FUNCTION "reject_change"();
