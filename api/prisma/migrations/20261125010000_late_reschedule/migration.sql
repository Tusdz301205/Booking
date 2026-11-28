ALTER TABLE appointment_change_requests
 ADD COLUMN late_reschedule boolean NOT NULL DEFAULT false,
 ADD COLUMN reschedule_deadline_at timestamptz(3);

ALTER TABLE appointment_change_requests ADD CONSTRAINT change_reschedule_deadline CHECK (
 (request_type='CANCEL' AND NOT late_reschedule AND reschedule_deadline_at IS NULL)
 OR (request_type='RESCHEDULE' AND (
   (reschedule_deadline_at IS NULL AND NOT late_reschedule)
   OR (reschedule_deadline_at IS NOT NULL AND late_reschedule=(created_at>reschedule_deadline_at))
 )));

CREATE FUNCTION protect_reschedule_deadline() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW.late_reschedule,NEW.reschedule_deadline_at,NEW.created_at,NEW.request_type,NEW.booking_id)
  IS DISTINCT FROM ROW(OLD.late_reschedule,OLD.reschedule_deadline_at,OLD.created_at,OLD.request_type,OLD.booking_id)
 THEN RAISE EXCEPTION 'Change request deadline snapshot is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER change_reschedule_deadline_immutable BEFORE UPDATE ON appointment_change_requests
 FOR EACH ROW EXECUTE FUNCTION protect_reschedule_deadline();
