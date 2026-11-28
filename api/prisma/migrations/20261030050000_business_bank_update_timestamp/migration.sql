BEGIN;
-- Existing bank records remain intact. For older records this is migration time,
-- not an invented historical verification/update time.
ALTER TABLE business_bank_accounts ADD COLUMN updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
COMMIT;
