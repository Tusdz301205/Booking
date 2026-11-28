-- Additive migration: preserves all historical settlements and wallet records.
CREATE TABLE business_withdrawals (
 id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 wallet_scope varchar(12) NOT NULL CHECK(wallet_scope IN ('DEMO','LIVE_LAB')),
 operation_key varchar(150) NOT NULL UNIQUE, fingerprint char(64) NOT NULL,
 amount_vnd bigint NOT NULL CHECK(amount_vnd>0), bank_snapshot jsonb NOT NULL CHECK(jsonb_typeof(bank_snapshot)='object'),
 status varchar(24) NOT NULL DEFAULT 'PENDING_APPROVAL', version integer NOT NULL DEFAULT 0 CHECK(version>=0),
 requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 reviewed_by uuid REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE, reviewed_at timestamptz(3), completed_at timestamptz(3), reason varchar(500),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT withdrawal_state CHECK(status IN ('PENDING_APPROVAL','PROCESSING','FAILED','REJECTED','CANCELLED','SIMULATED_COMPLETED')
  AND (status NOT IN ('PROCESSING','FAILED','SIMULATED_COMPLETED') OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
  AND ((status='SIMULATED_COMPLETED')=(completed_at IS NOT NULL)))
);
CREATE INDEX business_withdrawals_business_id_wallet_scope_created_at_idx ON business_withdrawals(business_id,wallet_scope,created_at);
CREATE INDEX business_withdrawals_status_updated_at_idx ON business_withdrawals(status,updated_at);
CREATE TABLE withdrawal_allocations (
 id uuid PRIMARY KEY, withdrawal_id uuid NOT NULL REFERENCES business_withdrawals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 payable_id uuid NOT NULL REFERENCES business_payables(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 amount_vnd bigint NOT NULL CHECK(amount_vnd>0), released boolean NOT NULL DEFAULT false,
 UNIQUE(withdrawal_id,payable_id)
);
CREATE INDEX withdrawal_allocations_payable_id_released_idx ON withdrawal_allocations(payable_id,released);
CREATE TABLE withdrawal_events (
 id uuid PRIMARY KEY, withdrawal_id uuid NOT NULL REFERENCES business_withdrawals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 from_status varchar(24), to_status varchar(24) NOT NULL, actor_id uuid REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 reason varchar(500) NOT NULL, created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX withdrawal_events_withdrawal_id_created_at_idx ON withdrawal_events(withdrawal_id,created_at);
CREATE TABLE withdrawal_attempts (
 id uuid PRIMARY KEY, withdrawal_id uuid NOT NULL REFERENCES business_withdrawals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 sequence integer NOT NULL CHECK(sequence>0), provider varchar(16) NOT NULL DEFAULT 'MOCK' CHECK(provider='MOCK'),
 status varchar(16) NOT NULL CHECK(status IN ('SUCCESS','FAILED')), reference varchar(100), error_code varchar(80),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(withdrawal_id,sequence), CHECK((status='SUCCESS')=(reference IS NOT NULL))
);
CREATE UNIQUE INDEX one_successful_withdrawal_attempt ON withdrawal_attempts(withdrawal_id) WHERE status='SUCCESS';

CREATE FUNCTION protect_withdrawal_identity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Withdrawal history cannot be deleted' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME IN ('withdrawal_events','withdrawal_attempts') THEN
   RAISE EXCEPTION 'Withdrawal evidence is immutable' USING ERRCODE='23514';
 ELSIF TG_TABLE_NAME='withdrawal_allocations' THEN
   IF (to_jsonb(NEW)-'released') IS DISTINCT FROM (to_jsonb(OLD)-'released') OR OLD.released OR NOT NEW.released THEN
     RAISE EXCEPTION 'Allocation identity is immutable' USING ERRCODE='23514'; END IF;
 ELSE
   IF (to_jsonb(NEW)-ARRAY['status','version','reviewed_by','reviewed_at','completed_at','reason','updated_at']) IS DISTINCT FROM
      (to_jsonb(OLD)-ARRAY['status','version','reviewed_by','reviewed_at','completed_at','reason','updated_at'])
      OR NEW.version<>OLD.version+1 OR NOT (
        (OLD.status='PENDING_APPROVAL' AND NEW.status IN ('PROCESSING','REJECTED','CANCELLED')) OR
        (OLD.status='PROCESSING' AND NEW.status IN ('FAILED','SIMULATED_COMPLETED')) OR
        (OLD.status='FAILED' AND NEW.status IN ('PROCESSING','CANCELLED'))) THEN
     RAISE EXCEPTION 'Invalid withdrawal transition or snapshot rewrite' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER withdrawal_identity BEFORE UPDATE OR DELETE ON business_withdrawals FOR EACH ROW EXECUTE FUNCTION protect_withdrawal_identity();
CREATE TRIGGER allocation_identity BEFORE UPDATE OR DELETE ON withdrawal_allocations FOR EACH ROW EXECUTE FUNCTION protect_withdrawal_identity();
CREATE TRIGGER withdrawal_event_identity BEFORE UPDATE OR DELETE ON withdrawal_events FOR EACH ROW EXECUTE FUNCTION protect_withdrawal_identity();
CREATE TRIGGER withdrawal_attempt_identity BEFORE UPDATE OR DELETE ON withdrawal_attempts FOR EACH ROW EXECUTE FUNCTION protect_withdrawal_identity();

-- Lock the original payable before reserving a fraction, including direct SQL writers.
CREATE FUNCTION lock_withdrawal_payable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM id FROM business_payables WHERE id=NEW.payable_id FOR UPDATE;
 RETURN NEW;
END $$;
CREATE TRIGGER withdrawal_payable_lock BEFORE INSERT OR UPDATE ON withdrawal_allocations FOR EACH ROW EXECUTE FUNCTION lock_withdrawal_payable();

CREATE FUNCTION check_withdrawal_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid; p business_payables; allocated numeric; BEGIN
 IF TG_TABLE_NAME='business_payables' THEN pid=NEW.id; ELSE pid=NEW.payable_id; END IF;
 SELECT * INTO p FROM business_payables WHERE id=pid;
 SELECT COALESCE(sum(amount_vnd),0) INTO allocated FROM withdrawal_allocations WHERE payable_id=pid AND NOT released;
 IF allocated>p.amount_vnd OR (allocated>0 AND p.settlement_id IS NOT NULL) OR EXISTS(
   SELECT 1 FROM withdrawal_allocations a JOIN business_withdrawals r ON r.id=a.withdrawal_id
   JOIN booking_deposits d ON d.id=p.deposit_id JOIN wallets w ON w.id=d.wallet_id
   WHERE a.payable_id=pid AND (r.business_id<>p.business_id OR r.wallet_scope<>w.scope
     OR a.released<>(r.status IN ('REJECTED','CANCELLED')))) THEN
   RAISE EXCEPTION 'Withdrawal exceeds payable, mixes scopes or duplicates legacy settlement' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER withdrawal_allocation_guard AFTER INSERT OR UPDATE ON withdrawal_allocations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_withdrawal_allocation();
CREATE CONSTRAINT TRIGGER withdrawal_legacy_guard AFTER INSERT OR UPDATE ON business_payables DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_withdrawal_allocation();

CREATE FUNCTION check_withdrawal_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE wid uuid; r business_withdrawals; total numeric; BEGIN
 IF TG_TABLE_NAME='business_withdrawals' THEN wid=NEW.id;
 ELSIF TG_TABLE_NAME='wallet_transfers' THEN
   IF NEW.operation_key NOT LIKE 'withdrawal:%' THEN RETURN NULL; END IF;
   wid=substring(NEW.operation_key FROM 12)::uuid;
 ELSE wid=NEW.withdrawal_id; END IF;
 SELECT * INTO r FROM business_withdrawals WHERE id=wid;
 IF NOT FOUND THEN RAISE EXCEPTION 'Withdrawal missing' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(amount_vnd),0) INTO total FROM withdrawal_allocations WHERE withdrawal_id=wid;
 IF total<>r.amount_vnd OR EXISTS(SELECT 1 FROM withdrawal_allocations WHERE withdrawal_id=wid AND released<>(r.status IN ('REJECTED','CANCELLED')))
 OR (SELECT count(*) FROM withdrawal_events WHERE withdrawal_id=wid)<>r.version+1
 OR NOT EXISTS(SELECT 1 FROM withdrawal_events WHERE withdrawal_id=wid AND to_status=r.status)
 OR (r.status='SIMULATED_COMPLETED' AND (NOT EXISTS(SELECT 1 FROM withdrawal_attempts WHERE withdrawal_id=wid AND status='SUCCESS')
   OR NOT EXISTS(SELECT 1 FROM wallet_transfers WHERE operation_key='withdrawal:'||wid::text AND kind='SETTLEMENT'
     AND amount_vnd=r.amount_vnd AND from_account='business:'||r.business_id::text||':payable' AND to_account='demo:settled')))
 OR (r.status<>'SIMULATED_COMPLETED' AND (EXISTS(SELECT 1 FROM withdrawal_attempts WHERE withdrawal_id=wid AND status='SUCCESS')
   OR EXISTS(SELECT 1 FROM wallet_transfers WHERE operation_key='withdrawal:'||wid::text))) THEN
   RAISE EXCEPTION 'Withdrawal allocation, history or ledger mismatch' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER withdrawal_balance_guard AFTER INSERT OR UPDATE ON business_withdrawals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_withdrawal_balance();
CREATE CONSTRAINT TRIGGER withdrawal_items_guard AFTER INSERT OR UPDATE ON withdrawal_allocations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_withdrawal_balance();
CREATE CONSTRAINT TRIGGER withdrawal_events_guard AFTER INSERT ON withdrawal_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_withdrawal_balance();
CREATE CONSTRAINT TRIGGER withdrawal_attempts_guard AFTER INSERT ON withdrawal_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_withdrawal_balance();
CREATE CONSTRAINT TRIGGER withdrawal_ledger_guard AFTER INSERT ON wallet_transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_withdrawal_balance();
