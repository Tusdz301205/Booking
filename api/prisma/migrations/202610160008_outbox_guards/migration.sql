BEGIN;
ALTER TABLE notification_outboxs ADD CONSTRAINT outbox_shape CHECK(attempts>=0 AND length(dedupe_key)>0 AND length(event_type)>0 AND length(aggregate_id)>0
 AND ((status='PROCESSING' AND locked_until IS NOT NULL) OR (status<>'PROCESSING' AND locked_until IS NULL))
 AND (status<>'DELIVERED' OR notification_id IS NOT NULL));
CREATE FUNCTION mvp48_notification_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE notification notifications%ROWTYPE; request_booking uuid;
BEGIN
 IF TG_TABLE_NAME='notifications' THEN
  IF TG_OP='UPDATE' AND (to_jsonb(NEW)-ARRAY['read_at','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['read_at','updated_at']) THEN
   PERFORM mvp48_fail('mvp48_notification_identity','Inbox content, recipient and event identity are immutable');
  END IF;
 ELSE
  IF TG_OP='UPDATE' THEN
   IF (to_jsonb(NEW)-ARRAY['status','attempts','available_at','locked_until','notification_id','updated_at']) IS DISTINCT FROM
    (to_jsonb(OLD)-ARRAY['status','attempts','available_at','locked_until','notification_id','updated_at'])
    OR (OLD.notification_id IS NOT NULL AND NEW.notification_id IS DISTINCT FROM OLD.notification_id)
    OR (OLD.status='DELIVERED' AND NEW.status<>'DELIVERED') THEN
    PERFORM mvp48_fail('mvp48_outbox_identity','Outbox event identity and successful delivery cannot be rewritten');
   END IF;
  END IF;
  IF NEW.notification_id IS NOT NULL THEN
   SELECT * INTO notification FROM notifications WHERE id=NEW.notification_id FOR SHARE;
   IF ROW(notification.user_id,notification.dedupe_key,notification.booking_id,notification.change_request_id)
    IS DISTINCT FROM ROW(NEW.user_id,NEW.dedupe_key,NEW.booking_id,NEW.change_request_id) THEN
    PERFORM mvp48_fail('mvp48_outbox_recipient','Delivered notification must match event recipient, dedupe and aggregate links');
   END IF;
  END IF;
 END IF;
 IF NEW.change_request_id IS NOT NULL THEN
  SELECT booking_id INTO request_booking FROM appointment_change_requests WHERE id=NEW.change_request_id;
  IF request_booking IS DISTINCT FROM NEW.booking_id THEN PERFORM mvp48_fail('mvp48_notification_request','Change request notification must retain its original booking'); END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notification_guard BEFORE INSERT OR UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION mvp48_notification_guard();
CREATE TRIGGER outbox_guard BEFORE INSERT OR UPDATE ON notification_outboxs FOR EACH ROW EXECUTE FUNCTION mvp48_notification_guard();
CREATE FUNCTION mvp48_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM mvp48_fail('mvp48_audit_history','Audit history is append-only'); RETURN NULL; END $$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION mvp48_audit_append_only();
COMMIT;
