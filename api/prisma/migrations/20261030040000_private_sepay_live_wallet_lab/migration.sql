BEGIN;
-- DropIndex
DROP INDEX "wallets_customer_id_key";

-- AlterTable
ALTER TABLE "sepay_webhook_events" ADD COLUMN     "channel" VARCHAR(24) NOT NULL DEFAULT 'LEGACY',
ADD COLUMN     "review_reason" VARCHAR(48),
ADD COLUMN     "reviewed_at" TIMESTAMPTZ(3),
ADD COLUMN     "top_up_id" UUID;

-- AlterTable
ALTER TABLE "wallets" ADD COLUMN     "scope" VARCHAR(12) NOT NULL DEFAULT 'DEMO';

-- AlterTable
ALTER TABLE "wallet_topups" ADD COLUMN     "bank_event_id" UUID,
ADD COLUMN     "receiver_snapshot" JSONB;

-- AlterTable
ALTER TABLE "wallet_transfers" ADD COLUMN     "available_after_vnd" BIGINT,
ADD COLUMN     "held_after_vnd" BIGINT,
ADD COLUMN     "wallet_version" INTEGER;

-- AlterTable
ALTER TABLE "sim_settlements" ADD COLUMN     "wallet_scope" VARCHAR(12) NOT NULL DEFAULT 'DEMO';

-- CreateIndex
CREATE INDEX "sepay_webhook_events_channel_processing_received_at_idx" ON "sepay_webhook_events"("channel", "processing", "received_at");

-- CreateIndex
CREATE INDEX "sepay_webhook_events_top_up_id_idx" ON "sepay_webhook_events"("top_up_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_customer_id_scope_key" ON "wallets"("customer_id", "scope");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_topups_bank_event_id_key" ON "wallet_topups"("bank_event_id");

-- CreateIndex
CREATE INDEX "wallet_topups_wallet_id_created_at_idx" ON "wallet_topups"("wallet_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transfers_wallet_id_wallet_version_key" ON "wallet_transfers"("wallet_id", "wallet_version");

-- AddForeignKey
ALTER TABLE "sepay_webhook_events" ADD CONSTRAINT "sepay_webhook_events_top_up_id_fkey" FOREIGN KEY ("top_up_id") REFERENCES "wallet_topups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_topups" ADD CONSTRAINT "wallet_topups_bank_event_id_fkey" FOREIGN KEY ("bank_event_id") REFERENCES "sepay_webhook_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE OR REPLACE FUNCTION protect_simulated_financial_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='booking_deposits' THEN IF OLD.funding_source<>'SIMULATED_WALLET' THEN IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END IF; END IF;
 IF TG_TABLE_NAME='deposit_refunds' THEN IF OLD.source<>'SIMULATED_WALLET' THEN IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END IF; END IF;
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Simulated financial records cannot be deleted' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='wallets' THEN
   IF ROW(NEW.id,NEW.customer_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.customer_id,OLD.created_at) THEN RAISE EXCEPTION 'Wallet ownership is immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='booking_deposits' THEN
   IF ROW(NEW.id,NEW.booking_id,NEW.wallet_id,NEW.funding_source,NEW.total_vnd,NEW.amount_vnd,NEW.remaining_vnd,NEW.rate_bps,NEW.cancellation_hours,NEW.confirmation_mode,NEW.pending_hold_minutes,NEW.payment_code,NEW.paid_at,NEW.expires_at) IS DISTINCT FROM ROW(OLD.id,OLD.booking_id,OLD.wallet_id,OLD.funding_source,OLD.total_vnd,OLD.amount_vnd,OLD.remaining_vnd,OLD.rate_bps,OLD.cancellation_hours,OLD.confirmation_mode,OLD.pending_hold_minutes,OLD.payment_code,OLD.paid_at,OLD.expires_at) OR (NEW.status<>OLD.status AND (OLD.status<>'HELD' OR NEW.status NOT IN ('APPLIED','FORFEITED','REFUNDED'))) THEN RAISE EXCEPTION 'Wallet deposit snapshot or terminal state is immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='business_payables' THEN
   IF (to_jsonb(NEW)-'settlement_id') IS DISTINCT FROM (to_jsonb(OLD)-'settlement_id') OR (OLD.settlement_id IS NOT NULL AND NEW.settlement_id IS DISTINCT FROM OLD.settlement_id) THEN RAISE EXCEPTION 'Payable identity or allocation is immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='sim_settlements' THEN
   IF (to_jsonb(NEW)-ARRAY['status','completed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','completed_at']) OR (OLD.status='SIMULATED_PAID' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD)) THEN RAISE EXCEPTION 'Settlement snapshot or terminal state is immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='wallet_topups' THEN
   IF (to_jsonb(NEW)-ARRAY['status','completed_at','receipt_identity','bank_event_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','completed_at','receipt_identity','bank_event_id']) OR (OLD.status<>'PENDING' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD)) THEN RAISE EXCEPTION 'Top-up identity or terminal state is immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='deposit_refunds' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN RAISE EXCEPTION 'Wallet refund is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

ALTER TABLE wallets ADD CONSTRAINT wallet_scope_values CHECK(scope IN ('DEMO','LIVE_LAB'));
ALTER TABLE sim_settlements ADD CONSTRAINT settlement_scope_values CHECK(wallet_scope IN ('DEMO','LIVE_LAB'));
ALTER TABLE wallet_topups DROP CONSTRAINT topup_values;
ALTER TABLE wallet_topups ADD CONSTRAINT topup_values CHECK(amount_vnd>0 AND amount_vnd<=1000000000 AND provider IN ('MOCK','SEPAY','SEPAY_LIVE') AND status IN ('PENDING','SUCCESS','FAILED','EXPIRED') AND (status NOT IN ('SUCCESS','FAILED') OR (completed_at IS NOT NULL AND receipt_identity IS NOT NULL)) AND (provider='SEPAY_LIVE' OR (receiver_snapshot IS NULL AND bank_event_id IS NULL)) AND (provider<>'SEPAY_LIVE' OR (jsonb_typeof(receiver_snapshot)='object' AND receiver_snapshot->>'environment'='live')));
ALTER TABLE wallet_transfers ADD CONSTRAINT ledger_after_values CHECK((wallet_version IS NULL AND available_after_vnd IS NULL AND held_after_vnd IS NULL) OR (wallet_id IS NOT NULL AND wallet_version>0 AND available_after_vnd>=0 AND held_after_vnd>=0));
-- Permit a separate *internal credit* clearing account; this is not bank cash.
ALTER TABLE wallet_transfers DROP CONSTRAINT transfer_values;
ALTER TABLE wallet_transfers ADD CONSTRAINT transfer_values CHECK(amount_vnd>0 AND from_account<>to_account AND ((wallet_id IS NOT NULL AND ((kind='TOPUP' AND from_account IN ('demo:clearing','lab:credit-clearing') AND to_account='wallet:'||wallet_id::text||':available') OR (kind='HOLD' AND from_account='wallet:'||wallet_id::text||':available' AND to_account='wallet:'||wallet_id::text||':held') OR (kind='REFUND' AND from_account='wallet:'||wallet_id::text||':held' AND to_account='wallet:'||wallet_id::text||':available') OR (kind='RELEASE' AND from_account='wallet:'||wallet_id::text||':held' AND to_account ~ '^business:[a-f0-9-]{36}:payable$'))) OR (wallet_id IS NULL AND kind='SETTLEMENT' AND from_account ~ '^business:[a-f0-9-]{36}:payable$' AND to_account='demo:settled')));
CREATE FUNCTION check_private_wallet_scope() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE actual_scope text; BEGIN
 IF TG_TABLE_NAME='wallets' THEN
  IF NEW.scope<>OLD.scope THEN RAISE EXCEPTION 'Wallet scope is immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='wallet_topups' THEN
  SELECT scope INTO actual_scope FROM wallets WHERE id=NEW.wallet_id;
  IF (NEW.provider='SEPAY_LIVE')<>(actual_scope='LIVE_LAB') THEN RAISE EXCEPTION 'Top-up provider/scope mismatch' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='wallet_transfers' AND NEW.kind='TOPUP' THEN
  SELECT scope INTO actual_scope FROM wallets WHERE id=NEW.wallet_id;
  IF (NEW.from_account='lab:credit-clearing')<>(actual_scope='LIVE_LAB') THEN RAISE EXCEPTION 'Clearing account/scope mismatch' USING ERRCODE='23514'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER private_wallet_scope_immutable BEFORE UPDATE ON wallets FOR EACH ROW EXECUTE FUNCTION check_private_wallet_scope();
CREATE TRIGGER private_topup_scope BEFORE INSERT OR UPDATE ON wallet_topups FOR EACH ROW EXECUTE FUNCTION check_private_wallet_scope();
CREATE TRIGGER private_transfer_scope BEFORE INSERT ON wallet_transfers FOR EACH ROW EXECUTE FUNCTION check_private_wallet_scope();
CREATE FUNCTION check_live_lab_credit_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE invoice_id uuid; row wallet_topups; BEGIN
 IF TG_TABLE_NAME='wallet_topups' THEN invoice_id=NEW.id; ELSE invoice_id=NEW.top_up_id; END IF;
 IF invoice_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO row FROM wallet_topups WHERE id=invoice_id;
 IF row.provider='SEPAY_LIVE' AND row.status='SUCCESS' AND NOT EXISTS(
  SELECT 1 FROM sepay_webhook_events e JOIN wallets w ON w.id=row.wallet_id
  WHERE e.id=row.bank_event_id AND e.top_up_id=row.id AND e.channel='WALLET_LIVE_LAB' AND e.connection_id IS NULL AND e.environment='live' AND e.processing='TOPUP_APPLIED' AND e.transfer_type='in' AND e.amount_vnd=row.amount_vnd AND e.account_number=row.receiver_snapshot->>'accountNumber' AND lower(e.gateway)=lower(row.receiver_snapshot->>'bankCode') AND w.scope='LIVE_LAB'
 ) THEN RAISE EXCEPTION 'Live lab credit requires its exact bank receipt' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='sepay_webhook_events' THEN
  IF NEW.channel='WALLET_LIVE_LAB' AND NEW.processing='TOPUP_APPLIED' AND (row.status<>'SUCCESS' OR row.bank_event_id<>NEW.id) THEN RAISE EXCEPTION 'Receipt does not match credited invoice' USING ERRCODE='23514'; END IF;
 END IF; RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER live_lab_invoice_receipt AFTER INSERT OR UPDATE ON wallet_topups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_live_lab_credit_receipt();
CREATE CONSTRAINT TRIGGER live_lab_receipt_invoice AFTER INSERT OR UPDATE ON sepay_webhook_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_live_lab_credit_receipt();
CREATE FUNCTION protect_live_lab_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.channel='WALLET_LIVE_LAB' THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Live lab bank receipt cannot be deleted' USING ERRCODE='23514'; END IF;
  IF (to_jsonb(NEW)-ARRAY['processing','review_reason','reviewed_at','top_up_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['processing','review_reason','reviewed_at','top_up_id']) OR (OLD.processing='TOPUP_APPLIED' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD)) THEN RAISE EXCEPTION 'Live lab receipt identity or applied state is immutable' USING ERRCODE='23514'; END IF;
 END IF; IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER live_lab_receipt_immutable BEFORE UPDATE OR DELETE ON sepay_webhook_events FOR EACH ROW EXECUTE FUNCTION protect_live_lab_receipt();
CREATE FUNCTION check_settlement_wallet_scope() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE sid uuid; BEGIN
 IF TG_TABLE_NAME='sim_settlements' THEN sid=NEW.id; ELSE sid=NEW.settlement_id; END IF;
 IF sid IS NOT NULL AND EXISTS(SELECT 1 FROM business_payables p JOIN booking_deposits d ON d.id=p.deposit_id JOIN wallets w ON w.id=d.wallet_id JOIN sim_settlements s ON s.id=p.settlement_id WHERE s.id=sid AND w.scope<>s.wallet_scope) THEN RAISE EXCEPTION 'Settlement cannot mix wallet scopes' USING ERRCODE='23514'; END IF; RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER settlement_wallet_scope AFTER INSERT OR UPDATE ON sim_settlements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_settlement_wallet_scope();
CREATE CONSTRAINT TRIGGER payable_wallet_scope AFTER INSERT OR UPDATE ON business_payables DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_settlement_wallet_scope();

COMMIT;
