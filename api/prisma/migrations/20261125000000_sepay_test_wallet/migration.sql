ALTER TABLE wallet_topups DROP CONSTRAINT topup_values;
ALTER TABLE wallet_topups ADD CONSTRAINT topup_values CHECK (
 amount_vnd>0 AND amount_vnd<=1000000000 AND provider IN ('MOCK','SEPAY','SEPAY_LIVE','SEPAY_TEST')
 AND status IN ('PENDING','SUCCESS','FAILED','EXPIRED')
 AND (status NOT IN ('SUCCESS','FAILED') OR (completed_at IS NOT NULL AND receipt_identity IS NOT NULL))
 AND (provider IN ('SEPAY_LIVE','SEPAY_TEST') OR (receiver_snapshot IS NULL AND bank_event_id IS NULL))
 AND (provider NOT IN ('SEPAY_LIVE','SEPAY_TEST') OR (receiver_snapshot IS NOT NULL AND jsonb_typeof(receiver_snapshot)='object' AND receiver_snapshot->>'environment'=CASE WHEN provider='SEPAY_TEST' THEN 'test' ELSE 'live' END))
);
CREATE FUNCTION check_test_wallet_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE invoice_id uuid; invoice wallet_topups;
BEGIN
 IF TG_TABLE_NAME='wallet_topups' THEN invoice_id=NEW.id; ELSE invoice_id=NEW.top_up_id; END IF;
 IF invoice_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO invoice FROM wallet_topups WHERE id=invoice_id;
 IF invoice.provider='SEPAY_TEST' AND invoice.status='SUCCESS' AND NOT EXISTS(
  SELECT 1 FROM sepay_webhook_events e JOIN wallets w ON w.id=invoice.wallet_id
  WHERE e.id=invoice.bank_event_id AND e.top_up_id=invoice.id AND e.channel='WALLET_TEST' AND e.connection_id IS NULL AND e.environment='test'
   AND e.processing='TOPUP_APPLIED' AND e.transfer_type='in' AND e.amount_vnd=invoice.amount_vnd
   AND e.account_number=invoice.receiver_snapshot->>'accountNumber' AND lower(e.gateway)=lower(invoice.receiver_snapshot->>'bankCode') AND w.scope='DEMO'
 ) THEN RAISE EXCEPTION 'Test wallet credit requires its exact sandbox receipt' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='sepay_webhook_events' THEN
 IF NEW.channel='WALLET_TEST' AND NEW.processing='TOPUP_APPLIED'
  AND (invoice.provider<>'SEPAY_TEST' OR invoice.status<>'SUCCESS' OR invoice.bank_event_id IS DISTINCT FROM NEW.id)
 THEN RAISE EXCEPTION 'Test receipt does not match credited invoice' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER test_wallet_invoice_receipt AFTER INSERT OR UPDATE ON wallet_topups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_test_wallet_receipt();
CREATE CONSTRAINT TRIGGER test_wallet_receipt_invoice AFTER INSERT OR UPDATE ON sepay_webhook_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_test_wallet_receipt();
