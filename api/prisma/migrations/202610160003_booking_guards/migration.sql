BEGIN;
-- These predicates deliberately contain no wall-clock expression. Expiry is a
-- persisted lifecycle transition; deferred exclusions validate final reschedules.
ALTER TABLE bookings ADD CONSTRAINT booking_interval CHECK(end_at>start_at AND isfinite(start_at) AND isfinite(end_at));
ALTER TABLE bookings ADD CONSTRAINT booking_amounts CHECK(total_original_amount>=0 AND total_discount_amount>=0 AND total_discount_amount<=total_original_amount AND total_estimated_amount=total_original_amount-total_discount_amount AND total_original_amount<='999999999999.99');
ALTER TABLE bookings ADD CONSTRAINT booking_pending_hold CHECK(status<>'PENDING' OR pending_expires_at IS NOT NULL);
ALTER TABLE bookings ADD CONSTRAINT booking_command_shape CHECK(
 (command_actor_id IS NULL AND key_hash IS NULL AND request_fingerprint IS NULL) OR
 (command_actor_id IS NOT NULL AND length(key_hash)>0 AND key_hash IS NOT NULL AND length(request_fingerprint)>0 AND request_fingerprint IS NOT NULL));
ALTER TABLE bookings ADD CONSTRAINT booking_versions CHECK(version>=0 AND result_version>0);
ALTER TABLE bookings ADD CONSTRAINT booking_customer_no_overlap EXCLUDE USING gist
 (customer_id WITH =, tstzrange(start_at,end_at,'[)') WITH &&)
 WHERE (status IN ('PENDING','CONFIRMED','CHECKED_IN')) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE booking_services ADD CONSTRAINT booking_item_interval CHECK(end_at>start_at AND isfinite(start_at) AND isfinite(end_at) AND duration_snapshot>0 AND end_at-start_at=make_interval(mins=>duration_snapshot));
ALTER TABLE booking_services ADD CONSTRAINT booking_item_amounts CHECK(price_original_snapshot>=0 AND discount_snapshot>=0 AND discount_snapshot<=price_original_snapshot AND price_final_snapshot=price_original_snapshot-discount_snapshot AND price_original_snapshot<='999999999999.99');
ALTER TABLE booking_services ADD CONSTRAINT booking_item_order CHECK(selection_order>=0 AND unit_ordinal>=0);
ALTER TABLE booking_services ADD CONSTRAINT booking_staff_no_overlap EXCLUDE USING gist
 (staff_id WITH =, tstzrange(start_at,end_at,'[)') WITH &&)
 WHERE (blocks_capacity) DEFERRABLE INITIALLY DEFERRED;
CREATE UNIQUE INDEX booking_initial_history_unique ON booking_status_histories(booking_id) WHERE from_status IS NULL;
ALTER TABLE booking_status_histories ADD CONSTRAINT booking_initial_history_shape CHECK(from_status IS NOT NULL OR to_status='PENDING');

CREATE FUNCTION mvp48_booking_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE scope uuid;
BEGIN
 IF TG_OP='DELETE' THEN PERFORM mvp48_fail('mvp48_booking_history','Bookings cannot be hard deleted'); END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'PENDING' THEN PERFORM mvp48_fail('mvp48_booking_transition','New bookings start PENDING'); END IF;
  IF NEW.combo_id IS NOT NULL THEN
   SELECT branch_id INTO scope FROM combos WHERE id=NEW.combo_id;
   IF scope IS DISTINCT FROM NEW.branch_id THEN PERFORM mvp48_fail('mvp48_booking_scope','Booking combo must belong to its branch'); END IF;
  END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['start_at','end_at','status','pending_expires_at','version','note','deleted_at','updated_at']) IS DISTINCT FROM
     (to_jsonb(OLD)-ARRAY['start_at','end_at','status','pending_expires_at','version','note','deleted_at','updated_at']) THEN
   PERFORM mvp48_fail('mvp48_booking_immutable','Booking identity, command and amounts are immutable');
  END IF;
  IF OLD.status NOT IN ('PENDING','CONFIRMED') AND ROW(NEW.start_at,NEW.end_at) IS DISTINCT FROM ROW(OLD.start_at,OLD.end_at) THEN
   PERFORM mvp48_fail('mvp48_booking_terminal','Started or terminal bookings cannot be rescheduled');
  END IF;
  IF NEW.status<>OLD.status AND NOT (
   (OLD.status='PENDING' AND NEW.status IN ('CONFIRMED','CANCELLED','REJECTED','EXPIRED')) OR
   (OLD.status='CONFIRMED' AND NEW.status IN ('CHECKED_IN','CANCELLED','NO_SHOW')) OR
   (OLD.status='CHECKED_IN' AND NEW.status IN ('COMPLETED','CANCELLED'))) THEN
   PERFORM mvp48_fail('mvp48_booking_transition','Invalid booking lifecycle transition');
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER booking_guard BEFORE INSERT OR UPDATE OR DELETE ON bookings FOR EACH ROW EXECUTE FUNCTION mvp48_booking_guard();

CREATE FUNCTION mvp48_booking_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent bookings%ROWTYPE; resource staff_profiles%ROWTYPE; svc services%ROWTYPE; qualified boolean; changing_slot boolean;
BEGIN
 IF TG_OP='DELETE' THEN PERFORM mvp48_fail('mvp48_booking_history','Booking service snapshots cannot be deleted'); END IF;
 IF TG_OP='UPDATE' AND
  (to_jsonb(NEW)-ARRAY['staff_id','start_at','end_at','blocks_capacity','updated_at']) IS DISTINCT FROM
  (to_jsonb(OLD)-ARRAY['staff_id','start_at','end_at','blocks_capacity','updated_at']) THEN
  PERFORM mvp48_fail('mvp48_booking_snapshot','Booking item identity and snapshots are immutable');
 END IF;
 -- Write, not just lock: stale repeatable-read writers must abort. Nested updates
 -- from the parent's status-sync trigger already own the parent tuple lock.
 IF pg_trigger_depth()=1 THEN UPDATE bookings SET updated_at=updated_at WHERE id=NEW.booking_id; END IF;
 SELECT * INTO parent FROM bookings WHERE id=NEW.booking_id;
 IF NOT FOUND THEN RETURN NEW; END IF; -- FK produces the ordinary missing-parent error.
 IF TG_OP='INSERT' AND EXISTS(SELECT 1 FROM booking_status_histories WHERE booking_id=NEW.booking_id AND from_status IS NULL) THEN
  PERFORM mvp48_fail('mvp48_booking_membership','Initial lifecycle history seals the purchased selection');
 END IF;
 NEW.blocks_capacity := parent.status IN ('PENDING','CONFIRMED','CHECKED_IN');
 changing_slot := TG_OP='INSERT';
 IF TG_OP='UPDATE' THEN changing_slot := ROW(NEW.staff_id,NEW.start_at,NEW.end_at) IS DISTINCT FROM ROW(OLD.staff_id,OLD.start_at,OLD.end_at); END IF;
 IF changing_slot THEN
  IF parent.status NOT IN ('PENDING','CONFIRMED') THEN PERFORM mvp48_fail('mvp48_booking_terminal','Started or terminal item assignments cannot change'); END IF;
  -- Shared fencing with staff transfer and qualification activation protects both
  -- operation orders under READ COMMITTED and REPEATABLE READ.
  UPDATE staff_profiles SET updated_at=updated_at WHERE id=NEW.staff_id;
  SELECT * INTO resource FROM staff_profiles WHERE id=NEW.staff_id;
  SELECT * INTO svc FROM services WHERE id=NEW.service_id FOR SHARE;
  SELECT active INTO qualified FROM staff_services WHERE staff_id=NEW.staff_id AND service_id=NEW.service_id FOR SHARE;
  IF resource.branch_id IS DISTINCT FROM parent.branch_id OR svc.branch_id IS DISTINCT FROM parent.branch_id OR qualified IS DISTINCT FROM true
     OR NOT resource.is_bookable OR resource.status<>'ACTIVE' OR resource.deleted_at IS NOT NULL
     OR NOT svc.is_bookable OR svc.status<>'ACTIVE' OR svc.deleted_at IS NOT NULL THEN
   PERFORM mvp48_fail('mvp48_booking_scope','Booking needs an active qualified resource and service in its branch');
  END IF;
  IF NEW.variant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM service_variants WHERE id=NEW.variant_id AND service_id=NEW.service_id) THEN
   PERFORM mvp48_fail('mvp48_booking_scope','Variant must belong to selected service');
  END IF;
  IF NEW.combo_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM combos WHERE id=NEW.combo_id AND branch_id=parent.branch_id) THEN
   PERFORM mvp48_fail('mvp48_booking_scope','Item combo must belong to booking branch');
  END IF;
  IF NOT EXISTS(SELECT 1 FROM service_categories c JOIN branches b ON b.business_id=c.business_id WHERE c.id=NEW.category_snapshot_id AND b.id=parent.branch_id) THEN
   PERFORM mvp48_fail('mvp48_booking_scope','Category snapshot must belong to booking tenant');
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER booking_item_guard BEFORE INSERT OR UPDATE OR DELETE ON booking_services FOR EACH ROW EXECUTE FUNCTION mvp48_booking_item_guard();

CREATE FUNCTION mvp48_booking_capacity_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status THEN
  UPDATE booking_services SET blocks_capacity=NEW.status IN ('PENDING','CONFIRMED','CHECKED_IN') WHERE booking_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER booking_capacity_sync AFTER UPDATE OF status ON bookings FOR EACH ROW EXECUTE FUNCTION mvp48_booking_capacity_sync();

CREATE FUNCTION mvp48_booking_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM mvp48_fail('mvp48_booking_history','Contact snapshots and lifecycle history are append-only');
 RETURN NULL;
END $$;
CREATE TRIGGER booking_contact_immutable BEFORE UPDATE OR DELETE ON booking_contacts FOR EACH ROW EXECUTE FUNCTION mvp48_booking_append_only();
CREATE TRIGGER booking_history_immutable BEFORE UPDATE OR DELETE ON booking_status_histories FOR EACH ROW EXECUTE FUNCTION mvp48_booking_append_only();

-- Creation writes Booking, items and contact, then its initial history LAST.
-- The immutable initial event seals membership without an extra state/table.
CREATE FUNCTION mvp48_booking_history_fence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE bookings SET updated_at=updated_at WHERE id=NEW.booking_id;
 RETURN NEW;
END $$;
CREATE TRIGGER booking_history_fence BEFORE INSERT ON booking_status_histories FOR EACH ROW EXECUTE FUNCTION mvp48_booking_history_fence();

CREATE FUNCTION mvp48_booking_final_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE booking_id_to_check uuid; parent bookings%ROWTYPE; item_count bigint; sum_original numeric; sum_discount numeric; sum_final numeric; first_start timestamptz; last_end timestamptz;
BEGIN
 IF TG_TABLE_NAME='bookings' THEN booking_id_to_check:=NEW.id; ELSE booking_id_to_check:=NEW.booking_id; END IF;
 SELECT * INTO parent FROM bookings WHERE id=booking_id_to_check;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT count(*),sum(price_original_snapshot),sum(discount_snapshot),sum(price_final_snapshot),min(start_at),max(end_at)
 INTO item_count,sum_original,sum_discount,sum_final,first_start,last_end FROM booking_services WHERE booking_id=parent.id;
 IF item_count=0 OR ROW(sum_original,sum_discount,sum_final) IS DISTINCT FROM ROW(parent.total_original_amount,parent.total_discount_amount,parent.total_estimated_amount)
  OR first_start IS DISTINCT FROM parent.start_at OR last_end IS DISTINCT FROM parent.end_at THEN
  PERFORM mvp48_fail('mvp48_booking_aggregate','Booking must contain items matching its amounts and interval envelope');
 END IF;
 IF NOT EXISTS(SELECT 1 FROM booking_contacts WHERE booking_id=parent.id) THEN
  PERFORM mvp48_fail('mvp48_booking_contact','Booking requires a contact snapshot');
 END IF;
 IF NOT EXISTS(SELECT 1 FROM booking_status_histories WHERE booking_id=parent.id AND from_status IS NULL) THEN
  PERFORM mvp48_fail('mvp48_booking_history','Booking requires its initial lifecycle event to seal item membership');
 END IF;
 IF EXISTS(SELECT 1 FROM booking_services WHERE booking_id=parent.id AND blocks_capacity IS DISTINCT FROM (parent.status IN ('PENDING','CONFIRMED','CHECKED_IN'))) THEN
  PERFORM mvp48_fail('mvp48_booking_capacity','Item capacity must match parent lifecycle');
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER booking_final_state AFTER INSERT OR UPDATE ON bookings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mvp48_booking_final_state();
CREATE CONSTRAINT TRIGGER booking_items_final_state AFTER INSERT OR UPDATE ON booking_services DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mvp48_booking_final_state();
COMMIT;
