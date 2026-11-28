BEGIN;
-- Existing promotions keep their automatic pricing behavior.
ALTER TABLE promotions ADD COLUMN code TEXT;
ALTER TABLE promotions ADD CONSTRAINT promotions_code_format CHECK (code IS NULL OR code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$');
-- Codes are unique within a business, including archived promotions, so an old
-- shared code cannot later identify an unrelated offer.
CREATE UNIQUE INDEX promotions_business_id_code_key ON promotions(business_id, code);
COMMIT;
