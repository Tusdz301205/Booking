BEGIN;
-- AlterTable
ALTER TABLE "booking_deposits" ADD COLUMN     "funding_source" VARCHAR(24) NOT NULL DEFAULT 'DIRECT_SEPAY',
ADD COLUMN     "rate_bps" INTEGER NOT NULL DEFAULT 3000,
ADD COLUMN     "wallet_id" UUID,
ALTER COLUMN "connection_id" DROP NOT NULL,
ALTER COLUMN "bank_code" DROP NOT NULL,
ALTER COLUMN "account_number" DROP NOT NULL,
ALTER COLUMN "account_name" DROP NOT NULL;

-- AlterTable
ALTER TABLE "deposit_refunds" ADD COLUMN     "operation_key" VARCHAR(150),
ADD COLUMN     "source" VARCHAR(24) NOT NULL DEFAULT 'DIRECT_SEPAY',
ALTER COLUMN "event_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "wallets" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "available_vnd" BIGINT NOT NULL DEFAULT 0,
    "held_vnd" BIGINT NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_topups" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "key_hash" CHAR(64) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "amount_vnd" BIGINT NOT NULL,
    "provider" VARCHAR(12) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "completed_at" TIMESTAMPTZ(3),
    "receipt_identity" VARCHAR(200),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_topups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_transfers" (
    "id" UUID NOT NULL,
    "wallet_id" UUID,
    "operation_key" VARCHAR(150) NOT NULL,
    "kind" VARCHAR(24) NOT NULL,
    "from_account" VARCHAR(100) NOT NULL,
    "to_account" VARCHAR(100) NOT NULL,
    "amount_vnd" BIGINT NOT NULL,
    "actor_id" UUID,
    "reason" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_bank_accounts" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "bank_code" VARCHAR(32) NOT NULL,
    "bank_name" VARCHAR(100) NOT NULL,
    "account_number" VARCHAR(64) NOT NULL,
    "account_name" VARCHAR(120) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_payables" (
    "id" UUID NOT NULL,
    "deposit_id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "amount_vnd" BIGINT NOT NULL,
    "reason" VARCHAR(40) NOT NULL,
    "settlement_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_payables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sim_settlements" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "operation_key" VARCHAR(150) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "amount_vnd" BIGINT NOT NULL,
    "bank_snapshot" JSONB NOT NULL,
    "period_start" TIMESTAMPTZ(3) NOT NULL,
    "period_end" TIMESTAMPTZ(3) NOT NULL,
    "actor_id" UUID NOT NULL,
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sim_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wallets_customer_id_key" ON "wallets"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_topups_code_key" ON "wallet_topups"("code");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_topups_receipt_identity_key" ON "wallet_topups"("receipt_identity");

-- CreateIndex
CREATE INDEX "wallet_topups_status_expires_at_idx" ON "wallet_topups"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_topups_wallet_id_key_hash_key" ON "wallet_topups"("wallet_id", "key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transfers_operation_key_key" ON "wallet_transfers"("operation_key");

-- CreateIndex
CREATE INDEX "wallet_transfers_wallet_id_created_at_idx" ON "wallet_transfers"("wallet_id", "created_at");

-- CreateIndex
CREATE INDEX "business_bank_accounts_business_id_created_at_idx" ON "business_bank_accounts"("business_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "business_payables_deposit_id_key" ON "business_payables"("deposit_id");

-- CreateIndex
CREATE INDEX "business_payables_business_id_settlement_id_created_at_idx" ON "business_payables"("business_id", "settlement_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "sim_settlements_operation_key_key" ON "sim_settlements"("operation_key");

-- CreateIndex
CREATE INDEX "sim_settlements_business_id_created_at_idx" ON "sim_settlements"("business_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "deposit_refunds_operation_key_key" ON "deposit_refunds"("operation_key");

-- AddForeignKey
ALTER TABLE "booking_deposits" ADD CONSTRAINT "booking_deposits_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_topups" ADD CONSTRAINT "wallet_topups_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transfers" ADD CONSTRAINT "wallet_transfers_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_bank_accounts" ADD CONSTRAINT "business_bank_accounts_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_payables" ADD CONSTRAINT "business_payables_deposit_id_fkey" FOREIGN KEY ("deposit_id") REFERENCES "booking_deposits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_payables" ADD CONSTRAINT "business_payables_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_payables" ADD CONSTRAINT "business_payables_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "sim_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sim_settlements" ADD CONSTRAINT "sim_settlements_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE booking_deposits DROP CONSTRAINT deposit_policy_values;
ALTER TABLE booking_deposits ADD CONSTRAINT deposit_policy_values CHECK(environment IN ('test','live') AND confirmation_mode IN ('AUTO','MANUAL') AND cancellation_hours>=0 AND pending_hold_minutes>0 AND rate_bps=3000 AND status IN ('AWAITING_PAYMENT','HELD','PAID','APPLIED','FORFEITED','EXPIRED','VOIDED','REFUND_DUE','REFUNDED'));
ALTER TABLE booking_deposits ADD CONSTRAINT deposit_funding_source CHECK((funding_source='DIRECT_SEPAY' AND wallet_id IS NULL AND connection_id IS NOT NULL AND bank_code IS NOT NULL AND account_number IS NOT NULL AND account_name IS NOT NULL) OR (funding_source='SIMULATED_WALLET' AND wallet_id IS NOT NULL AND connection_id IS NULL AND bank_code IS NULL AND account_number IS NULL AND account_name IS NULL AND environment='test' AND status IN ('HELD','APPLIED','FORFEITED','REFUNDED')));
ALTER TABLE wallets ADD CONSTRAINT wallet_nonnegative CHECK(available_vnd>=0 AND held_vnd>=0 AND version>=0);
ALTER TABLE wallet_topups ADD CONSTRAINT topup_values CHECK(amount_vnd>0 AND amount_vnd<=1000000000 AND provider IN ('MOCK','SEPAY') AND status IN ('PENDING','SUCCESS','FAILED','EXPIRED') AND (status NOT IN ('SUCCESS','FAILED') OR (completed_at IS NOT NULL AND receipt_identity IS NOT NULL)));
ALTER TABLE wallet_transfers ADD CONSTRAINT transfer_values CHECK(amount_vnd>0 AND from_account<>to_account AND ((wallet_id IS NOT NULL AND ((kind='TOPUP' AND from_account='demo:clearing' AND to_account='wallet:'||wallet_id::text||':available') OR (kind='HOLD' AND from_account='wallet:'||wallet_id::text||':available' AND to_account='wallet:'||wallet_id::text||':held') OR (kind='REFUND' AND from_account='wallet:'||wallet_id::text||':held' AND to_account='wallet:'||wallet_id::text||':available') OR (kind='RELEASE' AND from_account='wallet:'||wallet_id::text||':held' AND to_account ~ '^business:[a-f0-9-]{36}:payable$'))) OR (wallet_id IS NULL AND kind='SETTLEMENT' AND from_account ~ '^business:[a-f0-9-]{36}:payable$' AND to_account='demo:settled')));
ALTER TABLE wallet_transfers ADD CONSTRAINT wallet_transfer_actor_fk FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE deposit_refunds ADD CONSTRAINT refund_source CHECK((source='DIRECT_SEPAY' AND event_id IS NOT NULL AND operation_key IS NULL) OR (source='SIMULATED_WALLET' AND event_id IS NULL AND operation_key IS NOT NULL AND status='CONFIRMED'));
CREATE UNIQUE INDEX one_wallet_refund_per_deposit ON deposit_refunds(deposit_id) WHERE source='SIMULATED_WALLET';
CREATE UNIQUE INDEX one_default_settlement_bank ON business_bank_accounts(business_id) WHERE is_default;
ALTER TABLE business_bank_accounts ADD CONSTRAINT bank_demo_values CHECK(status IN ('PENDING','VERIFIED_DEMO') AND (NOT is_default OR status='VERIFIED_DEMO'));
ALTER TABLE business_payables ADD CONSTRAINT payable_positive CHECK(amount_vnd>0);
ALTER TABLE sim_settlements ADD CONSTRAINT settlement_demo_values CHECK(amount_vnd>0 AND period_end>period_start AND status IN ('PENDING','SIMULATED_PAID') AND jsonb_typeof(bank_snapshot)='object' AND (status<>'SIMULATED_PAID' OR completed_at IS NOT NULL));
CREATE FUNCTION reject_wallet_entry_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Financial entries are immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER wallet_entries_immutable BEFORE UPDATE OR DELETE ON wallet_transfers FOR EACH ROW EXECUTE FUNCTION reject_wallet_entry_mutation();
CREATE FUNCTION check_wallet_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE wid uuid; av bigint; held bigint; expected_av numeric; expected_held numeric; deposits_held numeric;
BEGIN
 IF TG_TABLE_NAME='wallets' THEN wid=NEW.id; ELSE wid=NEW.wallet_id; END IF;
 IF wid IS NULL THEN RETURN NULL; END IF;
 SELECT available_vnd,held_vnd INTO av,held FROM wallets WHERE id=wid;
 SELECT COALESCE(sum(CASE WHEN to_account='wallet:'||wid::text||':available' THEN amount_vnd ELSE 0 END)-sum(CASE WHEN from_account='wallet:'||wid::text||':available' THEN amount_vnd ELSE 0 END),0),COALESCE(sum(CASE WHEN to_account='wallet:'||wid::text||':held' THEN amount_vnd ELSE 0 END)-sum(CASE WHEN from_account='wallet:'||wid::text||':held' THEN amount_vnd ELSE 0 END),0) INTO expected_av,expected_held FROM wallet_transfers WHERE wallet_id=wid;
 SELECT COALESCE(sum(amount_vnd),0) INTO deposits_held FROM booking_deposits WHERE wallet_id=wid AND status='HELD';
 IF av<>expected_av OR held<>expected_held OR held<>deposits_held THEN RAISE EXCEPTION 'Wallet ledger/balance/held deposit mismatch' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM booking_deposits d JOIN bookings b ON b.id=d.booking_id JOIN wallets w ON w.id=d.wallet_id WHERE d.wallet_id=wid AND b.customer_id<>w.customer_id) THEN RAISE EXCEPTION 'Wallet booking ownership mismatch' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER wallet_balance_guard AFTER INSERT OR UPDATE ON wallets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_wallet_balance();
CREATE CONSTRAINT TRIGGER wallet_transfer_balance_guard AFTER INSERT ON wallet_transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_wallet_balance();
CREATE CONSTRAINT TRIGGER wallet_deposit_balance_guard AFTER INSERT OR UPDATE ON booking_deposits DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_wallet_balance();
CREATE FUNCTION check_payable_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM booking_deposits d JOIN bookings b ON b.id=d.booking_id JOIN branches br ON br.id=b.branch_id WHERE d.id=NEW.deposit_id AND d.funding_source='SIMULATED_WALLET' AND d.status IN ('APPLIED','FORFEITED') AND d.amount_vnd=NEW.amount_vnd AND br.business_id=NEW.business_id) OR EXISTS(SELECT 1 FROM deposit_refunds WHERE deposit_id=NEW.deposit_id AND source='SIMULATED_WALLET') THEN RAISE EXCEPTION 'Invalid or refunded settlement source' USING ERRCODE='23514'; END IF;
 IF NEW.settlement_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sim_settlements WHERE id=NEW.settlement_id AND business_id=NEW.business_id) THEN RAISE EXCEPTION 'Cross-business settlement' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER payable_source_guard AFTER INSERT OR UPDATE ON business_payables DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_payable_source();
CREATE FUNCTION check_wallet_refund() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.source='SIMULATED_WALLET' AND (EXISTS(SELECT 1 FROM business_payables WHERE deposit_id=NEW.deposit_id) OR NOT EXISTS(SELECT 1 FROM booking_deposits WHERE id=NEW.deposit_id AND funding_source='SIMULATED_WALLET' AND status='REFUNDED' AND amount_vnd=NEW.amount_vnd)) THEN RAISE EXCEPTION 'Cannot refund released deposit' USING ERRCODE='23514'; END IF; RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER wallet_refund_source_guard AFTER INSERT OR UPDATE ON deposit_refunds DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_wallet_refund();
CREATE FUNCTION check_sim_settlement() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE sid uuid; row sim_settlements; total numeric; BEGIN
 IF TG_TABLE_NAME='sim_settlements' THEN sid=NEW.id; ELSE sid=NEW.settlement_id; END IF; IF sid IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO row FROM sim_settlements WHERE id=sid; SELECT COALESCE(sum(amount_vnd),0) INTO total FROM business_payables WHERE settlement_id=sid;
 IF total<>row.amount_vnd THEN RAISE EXCEPTION 'Settlement items do not match total' USING ERRCODE='23514'; END IF;
 IF row.status='SIMULATED_PAID' AND NOT EXISTS(SELECT 1 FROM wallet_transfers WHERE operation_key='settled:'||sid::text AND kind='SETTLEMENT' AND amount_vnd=row.amount_vnd AND from_account='business:'||row.business_id::text||':payable') THEN RAISE EXCEPTION 'Settlement ledger missing' USING ERRCODE='23514'; END IF; RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER sim_settlement_amount_guard AFTER INSERT OR UPDATE ON sim_settlements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_sim_settlement();
CREATE CONSTRAINT TRIGGER sim_settlement_item_guard AFTER INSERT OR UPDATE ON business_payables DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_sim_settlement();
COMMIT;
