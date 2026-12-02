BEGIN;

-- Tiered loyalty discount:
--   delivered_at + 0..30 days  -> amount_tier_1  (100% of the 10% reward)
--   delivered_at + 31..60 days -> amount_tier_2  (2/3, rounded to nearest 5)
--   delivered_at + 61..90 days -> amount_tier_3  (1/3, rounded to nearest 5)
-- expires_at = valid_from + 90 days.
-- Legacy codes (issued before this migration) keep NULL tier columns and continue to use
-- the flat discount_amount until their own expires_at.
ALTER TABLE loyalty_codes
  ADD COLUMN IF NOT EXISTS amount_tier_1 INTEGER,
  ADD COLUMN IF NOT EXISTS amount_tier_2 INTEGER,
  ADD COLUMN IF NOT EXISTS amount_tier_3 INTEGER,
  ADD COLUMN IF NOT EXISTS valid_from    TIMESTAMPTZ,
  -- Codes can be shared, so the redeemer may differ from the customer the code was issued to.
  ADD COLUMN IF NOT EXISTS used_by_phone VARCHAR(20);

UPDATE loyalty_codes
   SET used_by_phone = customer_phone
 WHERE used_at IS NOT NULL AND used_by_phone IS NULL;

-- Used when un-sent reminders are removed/re-queued for a code.
CREATE INDEX IF NOT EXISTS idx_msgq_reference ON message_queue(reference_id);

COMMIT;
