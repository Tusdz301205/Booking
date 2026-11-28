-- Additive durable receipt inbox. Existing balances/bookings are not changed.
BEGIN;
CREATE TABLE "sepay_webhook_events" (
  "id" UUID NOT NULL,
  "environment" VARCHAR(4) NOT NULL,
  "provider_transaction_id" BIGINT NOT NULL,
  "gateway" VARCHAR(100) NOT NULL,
  "account_number" VARCHAR(64) NOT NULL,
  "transaction_at" TIMESTAMPTZ(3) NOT NULL,
  "transfer_type" VARCHAR(3) NOT NULL,
  "amount_vnd" BIGINT NOT NULL,
  "content" VARCHAR(2000) NOT NULL,
  "payment_code" VARCHAR(128),
  "reference_code" VARCHAR(255),
  "sub_account" VARCHAR(128),
  "description" VARCHAR(4000),
  "status" VARCHAR(24) NOT NULL DEFAULT 'REVIEW_REQUIRED',
  "fingerprint" CHAR(64) NOT NULL,
  "payload_sha256" CHAR(64) NOT NULL,
  "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sepay_webhook_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sepay_environment_check" CHECK ("environment" IN ('test','live')),
  CONSTRAINT "sepay_positive_transaction_check" CHECK ("provider_transaction_id" > 0 AND "amount_vnd" > 0),
  CONSTRAINT "sepay_receipt_status_check" CHECK (
    ("transfer_type"='in' AND "status"='REVIEW_REQUIRED') OR
    ("transfer_type"='out' AND "status"='IGNORED_OUTGOING')
  ),
  CONSTRAINT "sepay_hash_check" CHECK ("fingerprint" ~ '^[0-9a-f]{64}$' AND "payload_sha256" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "sepay_webhook_events_environment_provider_transaction_id_key"
  ON "sepay_webhook_events"("environment", "provider_transaction_id");
CREATE INDEX "sepay_webhook_events_environment_status_received_at_idx"
  ON "sepay_webhook_events"("environment", "status", "received_at");
COMMIT;
