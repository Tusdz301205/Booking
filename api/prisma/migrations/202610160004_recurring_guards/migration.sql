BEGIN;
ALTER TABLE recurring_booking_plans ADD CONSTRAINT recurring_shape CHECK(
 occurrence_count BETWEEN 1 AND 12 AND preferred_minute BETWEEN 0 AND 1439 AND isfinite(anchor_date)
 AND timezone='Asia/Ho_Chi_Minh' AND policy_version>0 AND result_version>0
 AND length(key_hash)>0 AND length(request_fingerprint)>0
 AND ((staff_mode='SAME_STAFF' AND staff_id IS NOT NULL) OR (staff_mode='ANY_AVAILABLE' AND staff_id IS NULL)));
ALTER TABLE bookings ADD CONSTRAINT booking_recurring_ordinal CHECK(
 (recurring_plan_id IS NULL AND occurrence_ordinal IS NULL) OR
 (recurring_plan_id IS NOT NULL AND occurrence_ordinal IS NOT NULL AND occurrence_ordinal>=0));

CREATE FUNCTION mvp48_recurring_start(anchor date, minute_of_day integer, frequency "RecurrenceFrequency", ordinal integer)
RETURNS timestamptz LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT (anchor::timestamp + make_interval(mins=>minute_of_day) +
  CASE frequency WHEN 'WEEKLY' THEN make_interval(days=>7*ordinal)
                 WHEN 'BIWEEKLY' THEN make_interval(days=>14*ordinal)
                 ELSE make_interval(months=>ordinal) END) AT TIME ZONE 'Asia/Ho_Chi_Minh'
$$;

CREATE FUNCTION mvp48_recurring_plan_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN PERFORM mvp48_fail('mvp48_recurring_history','Recurring plans cannot be deleted'); END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'CREATING' THEN PERFORM mvp48_fail('mvp48_recurring_transition','New plan must start CREATING'); END IF;
  IF NEW.staff_id IS NOT NULL THEN
   UPDATE staff_profiles SET updated_at=updated_at WHERE id=NEW.staff_id;
   IF NOT EXISTS(SELECT 1 FROM staff_profiles WHERE id=NEW.staff_id AND branch_id=NEW.branch_id AND status='ACTIVE' AND is_bookable AND deleted_at IS NULL) THEN
    PERFORM mvp48_fail('mvp48_recurring_scope','Requested staff must be bookable in plan branch');
   END IF;
  END IF;
  IF NEW.combo_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM combos WHERE id=NEW.combo_id AND branch_id=NEW.branch_id) THEN
   PERFORM mvp48_fail('mvp48_recurring_scope','Requested combo must belong to plan branch');
  END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','updated_at']) THEN
   PERFORM mvp48_fail('mvp48_recurring_immutable','Recurring identity, anchor, selection policy and command are immutable');
  END IF;
  IF NEW.status<>OLD.status AND NOT (
   (OLD.status='CREATING' AND NEW.status='ACTIVE') OR
   (OLD.status='ACTIVE' AND NEW.status IN ('PAUSED','CANCELLED')) OR
   (OLD.status='PAUSED' AND NEW.status IN ('ACTIVE','CANCELLED'))) THEN
   PERFORM mvp48_fail('mvp48_recurring_transition','Invalid recurring plan transition');
  END IF;
  IF OLD.status='CREATING' AND NEW.status='ACTIVE' THEN
   -- Activation seals plan membership only after every aggregate has sealed its
   -- items. Otherwise a late item could bypass initial staff/schedule checks.
   IF (SELECT count(*) FROM bookings WHERE recurring_plan_id=NEW.id)<>NEW.occurrence_count OR
    EXISTS(SELECT 1 FROM bookings b WHERE b.recurring_plan_id=NEW.id AND NOT EXISTS(
     SELECT 1 FROM booking_status_histories h WHERE h.booking_id=b.id AND h.from_status IS NULL)) THEN
    PERFORM mvp48_fail('mvp48_recurring_complete','Seal every finite booking before activating the plan');
   END IF;
   IF EXISTS(SELECT 1 FROM bookings WHERE recurring_plan_id=NEW.id AND start_at IS DISTINCT FROM mvp48_recurring_start(NEW.anchor_date,NEW.preferred_minute,NEW.frequency,occurrence_ordinal)) THEN
    PERFORM mvp48_fail('mvp48_recurring_schedule','Initial occurrences must follow the original calendar anchor');
   END IF;
   IF NEW.staff_mode='SAME_STAFF' AND EXISTS(SELECT 1 FROM booking_services i JOIN bookings b ON b.id=i.booking_id WHERE b.recurring_plan_id=NEW.id AND i.staff_id<>NEW.staff_id) THEN
    PERFORM mvp48_fail('mvp48_recurring_staff','Initial SAME_STAFF occurrences must use requested staff');
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER recurring_plan_guard BEFORE INSERT OR UPDATE OR DELETE ON recurring_booking_plans FOR EACH ROW EXECUTE FUNCTION mvp48_recurring_plan_guard();

CREATE FUNCTION mvp48_recurring_booking_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan recurring_booking_plans%ROWTYPE;
BEGIN
 IF NEW.recurring_plan_id IS NULL THEN RETURN NEW; END IF;
 UPDATE recurring_booking_plans SET updated_at=updated_at WHERE id=NEW.recurring_plan_id;
 SELECT * INTO plan FROM recurring_booking_plans WHERE id=NEW.recurring_plan_id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF plan.status<>'CREATING' THEN PERFORM mvp48_fail('mvp48_recurring_membership','All occurrences must be created before plan activation'); END IF;
 IF ROW(NEW.customer_id,NEW.branch_id,NEW.combo_id) IS DISTINCT FROM ROW(plan.customer_id,plan.branch_id,plan.combo_id)
  OR NEW.occurrence_ordinal IS NULL OR NEW.occurrence_ordinal<0 OR NEW.occurrence_ordinal>=plan.occurrence_count THEN
  PERFORM mvp48_fail('mvp48_recurring_scope','Occurrence identity must match its plan and finite ordinal set');
 END IF;
 IF NEW.start_at IS DISTINCT FROM mvp48_recurring_start(plan.anchor_date,plan.preferred_minute,plan.frequency,NEW.occurrence_ordinal) THEN
  PERFORM mvp48_fail('mvp48_recurring_schedule','Initial occurrence must match the original calendar anchor');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER recurring_booking_guard BEFORE INSERT ON bookings FOR EACH ROW EXECUTE FUNCTION mvp48_recurring_booking_guard();

CREATE FUNCTION mvp48_recurring_final_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan recurring_booking_plans%ROWTYPE; anchor_id uuid; anchor_count bigint; occurrence record; item_count bigint;
BEGIN
 SELECT * INTO plan FROM recurring_booking_plans WHERE id=NEW.id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF plan.status='CREATING' OR (SELECT count(*) FROM bookings WHERE recurring_plan_id=plan.id)<>plan.occurrence_count THEN
  PERFORM mvp48_fail('mvp48_recurring_complete','Committed recurring plan must contain every finite occurrence and be activated');
 END IF;
 SELECT id INTO anchor_id FROM bookings WHERE recurring_plan_id=plan.id AND occurrence_ordinal=0;
 SELECT count(*) INTO anchor_count FROM booking_services WHERE booking_id=anchor_id;
 IF anchor_id IS NULL OR anchor_count=0 THEN PERFORM mvp48_fail('mvp48_recurring_recipe','Ordinal zero must contain the real ordered recipe'); END IF;
 FOR occurrence IN SELECT id FROM bookings WHERE recurring_plan_id=plan.id LOOP
  SELECT count(*) INTO item_count FROM booking_services WHERE booking_id=occurrence.id;
  IF item_count<>anchor_count OR EXISTS(
   SELECT 1 FROM booking_services i WHERE i.booking_id=occurrence.id AND NOT EXISTS(
    SELECT 1 FROM booking_services a WHERE a.booking_id=anchor_id AND
     ROW(a.selection_order,a.unit_ordinal,a.service_id,a.variant_id,a.combo_id) IS NOT DISTINCT FROM
     ROW(i.selection_order,i.unit_ordinal,i.service_id,i.variant_id,i.combo_id))) THEN
   PERFORM mvp48_fail('mvp48_recurring_recipe','Every occurrence must preserve the ordered service/variant/combo units');
  END IF;
  IF plan.combo_id IS NOT NULL AND EXISTS(SELECT 1 FROM booking_services WHERE booking_id=occurrence.id AND combo_id IS DISTINCT FROM plan.combo_id) THEN
   PERFORM mvp48_fail('mvp48_recurring_recipe','Combo plan units must retain the requested combo identity');
  END IF;
  IF (SELECT count(DISTINCT selection_order) FROM booking_services WHERE booking_id=occurrence.id)<>
     (SELECT max(selection_order)::bigint+1 FROM booking_services WHERE booking_id=occurrence.id)
   OR EXISTS(SELECT 1 FROM booking_services WHERE booking_id=occurrence.id GROUP BY selection_order HAVING count(*)<>max(unit_ordinal)::bigint+1)
   OR EXISTS(SELECT 1 FROM booking_services a JOIN booking_services b ON b.booking_id=a.booking_id AND b.selection_order=a.selection_order
     WHERE a.booking_id=occurrence.id AND ROW(a.service_id,a.variant_id,a.combo_id) IS DISTINCT FROM ROW(b.service_id,b.variant_id,b.combo_id)) THEN
   PERFORM mvp48_fail('mvp48_recurring_recipe','Recipe groups and unit ordinals must be contiguous and share selection identity');
  END IF;
 END LOOP;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER recurring_final_state AFTER INSERT OR UPDATE ON recurring_booking_plans DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mvp48_recurring_final_state();
COMMIT;
