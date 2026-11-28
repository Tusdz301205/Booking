CREATE TYPE "LegalEntityType" AS ENUM ('ENTERPRISE', 'HOUSEHOLD_BUSINESS');

ALTER TABLE "businesses"
  ADD COLUMN "service_focus" TEXT,
  ADD COLUMN "legal_entity_type" "LegalEntityType",
  ADD COLUMN "legal_name" TEXT,
  ADD COLUMN "registration_number" TEXT,
  ADD COLUMN "registered_address" TEXT;
