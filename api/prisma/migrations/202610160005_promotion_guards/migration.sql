BEGIN;
ALTER TABLE promotions ADD CONSTRAINT promotion_shape CHECK(value>=0 AND value<='999999999999.99' AND (type<>'PERCENT' OR value<=100) AND ends_at>starts_at AND isfinite(starts_at) AND isfinite(ends_at));
CREATE FUNCTION mvp48_promotion_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND ROW(NEW.business_id,NEW.branch_id) IS DISTINCT FROM ROW(OLD.business_id,OLD.branch_id) THEN
  PERFORM mvp48_fail('mvp48_promotion_scope','Promotion tenant and branch scope are immutable');
 END IF;
 IF NEW.branch_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id AND business_id=NEW.business_id) THEN
  PERFORM mvp48_fail('mvp48_promotion_scope','Promotion branch must belong to its business');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER promotion_guard BEFORE INSERT OR UPDATE ON promotions FOR EACH ROW EXECUTE FUNCTION mvp48_promotion_guard();
CREATE FUNCTION mvp48_promotion_target_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p promotions%ROWTYPE; resource_branch uuid; target_promotion uuid;
BEGIN
 IF TG_OP='UPDATE' AND NEW.promotion_id<>OLD.promotion_id THEN
  PERFORM mvp48_fail('mvp48_promotion_scope','Reparent targets using explicit delete/insert');
 END IF;
 IF TG_OP='DELETE' THEN target_promotion:=OLD.promotion_id; ELSE target_promotion:=NEW.promotion_id; END IF;
 -- Serialize both target tables and mode changes, including repeatable-read
 -- write skew where each transaction removes one of the last two targets.
 UPDATE promotions SET updated_at=updated_at WHERE id=target_promotion;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 SELECT * INTO p FROM promotions WHERE id=target_promotion;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='promotion_services' THEN SELECT branch_id INTO resource_branch FROM services WHERE id=NEW.service_id;
 ELSE SELECT branch_id INTO resource_branch FROM combos WHERE id=NEW.combo_id; END IF;
 IF NOT EXISTS(SELECT 1 FROM branches WHERE id=resource_branch AND business_id=p.business_id)
  OR (p.branch_id IS NOT NULL AND p.branch_id IS DISTINCT FROM resource_branch) THEN
  PERFORM mvp48_fail('mvp48_promotion_target','Promotion targets must match business and optional branch');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER promotion_service_guard BEFORE INSERT OR UPDATE OR DELETE ON promotion_services FOR EACH ROW EXECUTE FUNCTION mvp48_promotion_target_guard();
CREATE TRIGGER promotion_combo_guard BEFORE INSERT OR UPDATE OR DELETE ON promotion_combos FOR EACH ROW EXECUTE FUNCTION mvp48_promotion_target_guard();
CREATE FUNCTION mvp48_promotion_final() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p promotions%ROWTYPE; target_promotion uuid;
BEGIN
 IF TG_TABLE_NAME='promotions' THEN target_promotion:=NEW.id;
 ELSIF TG_OP='DELETE' THEN target_promotion:=OLD.promotion_id;
 ELSE target_promotion:=NEW.promotion_id; END IF;
 SELECT * INTO p FROM promotions WHERE id=target_promotion;
 IF FOUND AND p.target_mode='SELECTED' AND NOT EXISTS(SELECT 1 FROM promotion_services WHERE promotion_id=p.id)
  AND NOT EXISTS(SELECT 1 FROM promotion_combos WHERE promotion_id=p.id) THEN
  PERFORM mvp48_fail('mvp48_promotion_targets','SELECTED promotion needs at least one explicit target');
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER promotion_final AFTER INSERT OR UPDATE ON promotions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mvp48_promotion_final();
CREATE CONSTRAINT TRIGGER promotion_service_final AFTER INSERT OR UPDATE OR DELETE ON promotion_services DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mvp48_promotion_final();
CREATE CONSTRAINT TRIGGER promotion_combo_final AFTER INSERT OR UPDATE OR DELETE ON promotion_combos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mvp48_promotion_final();
COMMIT;
