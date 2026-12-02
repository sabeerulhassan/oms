-- New order stage between 'confirmed' and 'dispatched':
--   confirmed -> waybill_printed -> dispatched -> delivered
-- NOTE: Kept as the ONLY statement in this file. Postgres does not allow a newly added
-- enum value to be used in the same transaction that added it (same pattern as 011).
ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'waybill_printed' BEFORE 'dispatched';
