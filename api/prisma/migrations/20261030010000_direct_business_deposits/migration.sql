BEGIN;
-- DropIndex
DROP INDEX "sepay_webhook_events_environment_provider_transaction_id_key";

-- AlterTable
ALTER TABLE "sepay_webhook_events" ADD COLUMN     "connection_id" UUID,
ADD COLUMN     "deposit_id" UUID,
ADD COLUMN     "processing" VARCHAR(24) NOT NULL DEFAULT 'UNMATCHED';

-- CreateTable
CREATE TABLE "payment_connections" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "environment" VARCHAR(4) NOT NULL,
    "bank_code" VARCHAR(32) NOT NULL,
    "account_number" VARCHAR(64) NOT NULL,
    "account_name" VARCHAR(120) NOT NULL,
    "encrypted_secret" TEXT NOT NULL,
    "verification_code" VARCHAR(32) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'SETUP',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_deposits" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "payment_code" VARCHAR(32) NOT NULL,
    "total_vnd" BIGINT NOT NULL,
    "amount_vnd" BIGINT NOT NULL,
    "remaining_vnd" BIGINT NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "environment" VARCHAR(4) NOT NULL,
    "bank_code" VARCHAR(32) NOT NULL,
    "account_number" VARCHAR(64) NOT NULL,
    "account_name" VARCHAR(120) NOT NULL,
    "confirmation_mode" VARCHAR(6) NOT NULL,
    "pending_hold_minutes" INTEGER NOT NULL,
    "cancellation_hours" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "paid_at" TIMESTAMPTZ(3),
    "store_received_at" TIMESTAMPTZ(3),
    "store_received_by_id" UUID,
    "store_reference" VARCHAR(200),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_deposits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deposit_refunds" (
    "id" UUID NOT NULL,
    "deposit_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "amount_vnd" BIGINT NOT NULL,
    "reason" VARCHAR(40) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "destination" JSONB,
    "reference" VARCHAR(200),
    "reported_at" TIMESTAMPTZ(3),
    "confirmed_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deposit_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_connections_verification_code_key" ON "payment_connections"("verification_code");

-- CreateIndex
CREATE INDEX "payment_connections_business_id_created_at_idx" ON "payment_connections"("business_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "booking_deposits_booking_id_key" ON "booking_deposits"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "booking_deposits_payment_code_key" ON "booking_deposits"("payment_code");

-- CreateIndex
CREATE INDEX "booking_deposits_connection_id_status_expires_at_idx" ON "booking_deposits"("connection_id", "status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "deposit_refunds_event_id_key" ON "deposit_refunds"("event_id");

-- CreateIndex
CREATE INDEX "deposit_refunds_deposit_id_status_idx" ON "deposit_refunds"("deposit_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sepay_webhook_events_connection_id_environment_provider_tra_key" ON "sepay_webhook_events"("connection_id", "environment", "provider_transaction_id");

-- AddForeignKey
ALTER TABLE "sepay_webhook_events" ADD CONSTRAINT "sepay_webhook_events_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "payment_connections"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sepay_webhook_events" ADD CONSTRAINT "sepay_webhook_events_deposit_id_fkey" FOREIGN KEY ("deposit_id") REFERENCES "booking_deposits"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_connections" ADD CONSTRAINT "payment_connections_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_deposits" ADD CONSTRAINT "booking_deposits_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_deposits" ADD CONSTRAINT "booking_deposits_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "payment_connections"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deposit_refunds" ADD CONSTRAINT "deposit_refunds_deposit_id_fkey" FOREIGN KEY ("deposit_id") REFERENCES "booking_deposits"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deposit_refunds" ADD CONSTRAINT "deposit_refunds_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "sepay_webhook_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


CREATE UNIQUE INDEX sepay_legacy_event_identity_key ON sepay_webhook_events(environment,provider_transaction_id) WHERE connection_id IS NULL;
CREATE UNIQUE INDEX payment_connection_one_enabled ON payment_connections(business_id) WHERE enabled;
CREATE UNIQUE INDEX deposit_one_applied_receipt ON sepay_webhook_events(deposit_id) WHERE processing='APPLIED';
ALTER TABLE payment_connections ADD CONSTRAINT payment_connection_values CHECK(environment IN ('test','live') AND status IN ('SETUP','READY') AND (NOT enabled OR (status='READY' AND verified_at IS NOT NULL)));
ALTER TABLE booking_deposits ADD CONSTRAINT deposit_money_values CHECK(amount_vnd>0 AND total_vnd=amount_vnd+remaining_vnd AND remaining_vnd>=0 AND amount_vnd=ceil(total_vnd::numeric*0.3));
ALTER TABLE booking_deposits ADD CONSTRAINT deposit_policy_values CHECK(environment IN ('test','live') AND confirmation_mode IN ('AUTO','MANUAL') AND cancellation_hours>=0 AND pending_hold_minutes>0 AND status IN ('AWAITING_PAYMENT','PAID','APPLIED','FORFEITED','EXPIRED','VOIDED','REFUND_DUE','REFUNDED'));
ALTER TABLE deposit_refunds ADD CONSTRAINT deposit_refund_values CHECK(amount_vnd>0 AND status IN ('PENDING','REPORTED','CONFIRMED') AND (status='PENDING' OR (reference IS NOT NULL AND reported_at IS NOT NULL)) AND (status<>'CONFIRMED' OR confirmed_at IS NOT NULL));
COMMIT;
