BEGIN;
-- Historical direct SePay rows retain their existing lifecycle and bank reports.
CREATE FUNCTION protect_simulated_financial_identity() RETURNS trigger LANGUAGE plpgsql AS $$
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
   IF (to_jsonb(NEW)-ARRAY['status','completed_at','receipt_identity']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','completed_at','receipt_identity']) OR (OLD.status<>'PENDING' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD)) THEN RAISE EXCEPTION 'Top-up identity or terminal state is immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='deposit_refunds' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN RAISE EXCEPTION 'Wallet refund is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER wallet_identity BEFORE UPDATE OR DELETE ON wallets FOR EACH ROW EXECUTE FUNCTION protect_simulated_financial_identity();
CREATE TRIGGER wallet_topup_identity BEFORE UPDATE OR DELETE ON wallet_topups FOR EACH ROW EXECUTE FUNCTION protect_simulated_financial_identity();
CREATE TRIGGER wallet_deposit_identity BEFORE UPDATE OR DELETE ON booking_deposits FOR EACH ROW EXECUTE FUNCTION protect_simulated_financial_identity();
CREATE TRIGGER wallet_refund_identity BEFORE UPDATE OR DELETE ON deposit_refunds FOR EACH ROW EXECUTE FUNCTION protect_simulated_financial_identity();
CREATE TRIGGER wallet_payable_identity BEFORE UPDATE OR DELETE ON business_payables FOR EACH ROW EXECUTE FUNCTION protect_simulated_financial_identity();
CREATE TRIGGER wallet_settlement_identity BEFORE UPDATE OR DELETE ON sim_settlements FOR EACH ROW EXECUTE FUNCTION protect_simulated_financial_identity();
COMMIT;
