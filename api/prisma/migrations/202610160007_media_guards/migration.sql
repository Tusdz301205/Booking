BEGIN;
ALTER TABLE media_files ADD CONSTRAINT media_shape CHECK(size_bytes>0 AND length(storage_key)>0 AND sha256 ~ '^[a-fA-F0-9]{64}$' AND (purpose NOT IN ('LEGAL_DOCUMENT','CONSENT_PROOF') OR visibility='PRIVATE'));
ALTER TABLE service_images ADD CONSTRAINT result_public_consent CHECK(image_type<>'RESULT' OR visibility<>'PUBLIC' OR (
 (consent_subject_id IS NOT NULL OR (consent_subject_reference IS NOT NULL AND length(btrim(consent_subject_reference))>0 AND proof_media_id IS NOT NULL))
 AND consent_captured_at IS NOT NULL AND consent_source IS NOT NULL AND length(btrim(consent_source))>0
 AND consent_version IS NOT NULL AND length(btrim(consent_version))>0 AND consent_captured_by_id IS NOT NULL
 AND published_at IS NOT NULL AND published_by_id IS NOT NULL AND consent_captured_at<=published_at AND revoked_at IS NULL AND deleted_at IS NULL));
CREATE FUNCTION mvp48_media_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND ROW(NEW.purpose,NEW.business_id,NEW.branch_id,NEW.uploader_id,NEW.storage_key,NEW.sha256,NEW.size_bytes,NEW.mime_type)
  IS DISTINCT FROM ROW(OLD.purpose,OLD.business_id,OLD.branch_id,OLD.uploader_id,OLD.storage_key,OLD.sha256,OLD.size_bytes,OLD.mime_type) THEN
  PERFORM mvp48_fail('mvp48_media_identity','Media byte identity, purpose and ownership are immutable');
 END IF;
 IF NEW.purpose='AVATAR' AND (NEW.business_id IS NOT NULL OR NEW.branch_id IS NOT NULL) THEN
  PERFORM mvp48_fail('mvp48_media_scope','Avatar is personal media');
 END IF;
 IF NEW.purpose<>'AVATAR' AND NEW.business_id IS NULL THEN PERFORM mvp48_fail('mvp48_media_scope','Tenant media requires business ownership'); END IF;
 IF NEW.branch_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id AND business_id=NEW.business_id) THEN
  PERFORM mvp48_fail('mvp48_media_scope','Media branch belongs to another business');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER media_guard BEFORE INSERT OR UPDATE ON media_files FOR EACH ROW EXECUTE FUNCTION mvp48_media_guard();

CREATE FUNCTION mvp48_image_scope_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m media_files%ROWTYPE; tenant uuid; target_branch uuid; expected_purpose "MediaPurpose"; proof media_files%ROWTYPE; booked bookings%ROWTYPE; item booking_services%ROWTYPE;
BEGIN
 IF TG_OP='DELETE' THEN
  UPDATE media_files SET updated_at=updated_at WHERE id=OLD.media_id;
  RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' AND NEW.media_id<>OLD.media_id THEN PERFORM mvp48_fail('mvp48_media_identity','Replace media links by explicit delete/insert'); END IF;
 UPDATE media_files SET updated_at=updated_at WHERE id=NEW.media_id;
 SELECT * INTO m FROM media_files WHERE id=NEW.media_id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 CASE TG_TABLE_NAME
  WHEN 'business_images' THEN tenant:=NEW.business_id;
  WHEN 'branch_images' THEN target_branch:=NEW.branch_id;SELECT business_id INTO tenant FROM branches WHERE id=target_branch;
  WHEN 'service_images' THEN SELECT s.branch_id,b.business_id INTO target_branch,tenant FROM services s JOIN branches b ON b.id=s.branch_id WHERE s.id=NEW.service_id;
  WHEN 'combo_images' THEN SELECT s.branch_id,b.business_id INTO target_branch,tenant FROM combos s JOIN branches b ON b.id=s.branch_id WHERE s.id=NEW.combo_id;
  WHEN 'staff_images' THEN SELECT s.branch_id,b.business_id INTO target_branch,tenant FROM staff_profiles s JOIN branches b ON b.id=s.branch_id WHERE s.id=NEW.staff_id;
  WHEN 'business_documents' THEN tenant:=NEW.business_id;
  WHEN 'branch_documents' THEN target_branch:=NEW.branch_id;SELECT business_id INTO tenant FROM branches WHERE id=target_branch;
 END CASE;
 expected_purpose:='PROMOTIONAL';
 IF TG_TABLE_NAME IN ('business_documents','branch_documents') THEN expected_purpose:='LEGAL_DOCUMENT';
 ELSIF TG_TABLE_NAME='service_images' THEN
  IF NEW.image_type='RESULT' THEN expected_purpose:='RESULT'; END IF;
 END IF;
 IF m.business_id IS DISTINCT FROM tenant OR (m.branch_id IS NOT NULL AND m.branch_id IS DISTINCT FROM target_branch) OR m.purpose<>expected_purpose THEN
  PERFORM mvp48_fail('mvp48_media_link','Linked media purpose or tenant/branch does not match target');
 END IF;
 IF TG_TABLE_NAME='service_images' THEN
  IF TG_OP='UPDATE' AND ROW(NEW.service_id,NEW.image_type,NEW.booking_id,NEW.booking_service_id,NEW.consent_subject_id,NEW.consent_subject_reference,NEW.proof_media_id)
   IS DISTINCT FROM ROW(OLD.service_id,OLD.image_type,OLD.booking_id,OLD.booking_service_id,OLD.consent_subject_id,OLD.consent_subject_reference,OLD.proof_media_id) THEN
   PERFORM mvp48_fail('mvp48_media_identity','Image provenance and identified subject cannot be rewritten');
  END IF;
  IF NEW.booking_id IS NOT NULL THEN
   SELECT * INTO booked FROM bookings WHERE id=NEW.booking_id;
   IF booked.branch_id IS DISTINCT FROM target_branch OR NEW.consent_subject_id IS DISTINCT FROM booked.customer_id THEN
    PERFORM mvp48_fail('mvp48_result_provenance','Result booking and subject must match service branch/customer');
   END IF;
  END IF;
  IF NEW.booking_service_id IS NOT NULL THEN
   SELECT * INTO item FROM booking_services WHERE id=NEW.booking_service_id;
   IF item.booking_id IS DISTINCT FROM NEW.booking_id OR item.service_id IS DISTINCT FROM NEW.service_id THEN
    PERFORM mvp48_fail('mvp48_result_provenance','Result item must match booking and service');
   END IF;
  END IF;
  IF NEW.proof_media_id IS NOT NULL THEN
   UPDATE media_files SET updated_at=updated_at WHERE id=NEW.proof_media_id;
   SELECT * INTO proof FROM media_files WHERE id=NEW.proof_media_id FOR SHARE;
   IF proof.purpose IS DISTINCT FROM 'CONSENT_PROOF' OR proof.business_id IS DISTINCT FROM tenant OR proof.visibility IS DISTINCT FROM 'PRIVATE' OR proof.deleted_at IS NOT NULL THEN
    PERFORM mvp48_fail('mvp48_result_proof','Consent proof must be private same-business evidence');
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER business_image_guard BEFORE INSERT OR UPDATE OR DELETE ON business_images FOR EACH ROW EXECUTE FUNCTION mvp48_image_scope_guard();
CREATE TRIGGER branch_image_guard BEFORE INSERT OR UPDATE OR DELETE ON branch_images FOR EACH ROW EXECUTE FUNCTION mvp48_image_scope_guard();
CREATE TRIGGER service_image_guard BEFORE INSERT OR UPDATE OR DELETE ON service_images FOR EACH ROW EXECUTE FUNCTION mvp48_image_scope_guard();
CREATE TRIGGER combo_image_guard BEFORE INSERT OR UPDATE OR DELETE ON combo_images FOR EACH ROW EXECUTE FUNCTION mvp48_image_scope_guard();
CREATE TRIGGER staff_image_guard BEFORE INSERT OR UPDATE OR DELETE ON staff_images FOR EACH ROW EXECUTE FUNCTION mvp48_image_scope_guard();
CREATE TRIGGER business_document_guard BEFORE INSERT OR UPDATE OR DELETE ON business_documents FOR EACH ROW EXECUTE FUNCTION mvp48_image_scope_guard();
CREATE TRIGGER branch_document_guard BEFORE INSERT OR UPDATE OR DELETE ON branch_documents FOR EACH ROW EXECUTE FUNCTION mvp48_image_scope_guard();

-- A PUBLIC result file requires every linked use to remain live and consented.
-- Atomic withdrawal first/last updates are permitted, but cannot commit PUBLIC
-- bytes beside a private/revoked/deleted image. The API must apply the same gate.
CREATE FUNCTION mvp48_media_final() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE media_id_to_check uuid; m media_files%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='media_files' THEN media_id_to_check:=NEW.id;
 ELSIF TG_OP='DELETE' THEN media_id_to_check:=OLD.media_id;
 ELSE media_id_to_check:=NEW.media_id; END IF;
 SELECT * INTO m FROM media_files WHERE id=media_id_to_check;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF m.purpose='RESULT' AND m.visibility='PUBLIC' THEN
  IF m.deleted_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM service_images WHERE media_id=m.id AND image_type='RESULT') OR
   EXISTS(SELECT 1 FROM service_images WHERE media_id=m.id AND (visibility<>'PUBLIC' OR revoked_at IS NOT NULL OR deleted_at IS NOT NULL)) THEN
   PERFORM mvp48_fail('mvp48_result_delivery','Public result bytes require live public consented image links');
  END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM service_images i JOIN media_files proof ON proof.id=i.proof_media_id
  WHERE (i.media_id=m.id OR i.proof_media_id=m.id) AND i.image_type='RESULT' AND i.visibility='PUBLIC'
   AND (proof.visibility<>'PRIVATE' OR proof.purpose<>'CONSENT_PROOF' OR proof.deleted_at IS NOT NULL)) THEN
  PERFORM mvp48_fail('mvp48_result_proof','Published consent evidence cannot be deleted or exposed');
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER media_final AFTER INSERT OR UPDATE ON media_files DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mvp48_media_final();
CREATE CONSTRAINT TRIGGER service_image_final AFTER INSERT OR UPDATE OR DELETE ON service_images DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mvp48_media_final();
COMMIT;
