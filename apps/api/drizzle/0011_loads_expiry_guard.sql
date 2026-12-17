-- Only a load still waiting for payment can expire (plan 0021; rule 4.2): `paid → payment_expired`
-- would erase received money. `closed` is left to loads_final_state_immutable.
CREATE TRIGGER "loads_expiry_requires_unpaid" BEFORE UPDATE ON "loads" FOR EACH ROW
  WHEN (
    NEW."status" = 'payment_expired'
    AND OLD."status" NOT IN ('awaiting_payment', 'payment_expired', 'closed')
  )
  EXECUTE FUNCTION "reject_change"();
