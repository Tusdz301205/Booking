-- Additive only. Does not alter existing reviews, bookings or media.
ALTER TYPE "MediaPurpose" ADD VALUE 'REVIEW_PHOTO';
CREATE TABLE review_photos (
 id uuid PRIMARY KEY,
 booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 media_id uuid NOT NULL UNIQUE REFERENCES media_files(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 review_id uuid REFERENCES reviews(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 sort_order integer NOT NULL DEFAULT 0 CHECK(sort_order BETWEEN 0 AND 4),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(review_id,sort_order)
);
CREATE INDEX review_photos_booking_id_idx ON review_photos(booking_id);
CREATE FUNCTION review_photo_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE; m media_files%ROWTYPE; r reviews%ROWTYPE; owner_user uuid;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Review photos are retained' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['review_id','sort_order']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['review_id','sort_order']) OR (OLD.review_id IS NOT NULL AND ROW(NEW.review_id,NEW.sort_order) IS DISTINCT FROM ROW(OLD.review_id,OLD.sort_order))) THEN
  RAISE EXCEPTION 'Review photo identity is immutable' USING ERRCODE='23514';
 END IF;
 SELECT * INTO b FROM bookings WHERE id=NEW.booking_id;
 SELECT user_id INTO owner_user FROM customer_profiles WHERE id=b.customer_id;
 SELECT * INTO m FROM media_files WHERE id=NEW.media_id FOR SHARE;
 IF b.id IS NULL OR b.status<>'COMPLETED' OR m.id IS NULL OR m.purpose::text<>'REVIEW_PHOTO' OR m.uploader_id IS DISTINCT FROM owner_user OR m.branch_id IS DISTINCT FROM b.branch_id OR m.business_id IS DISTINCT FROM (SELECT business_id FROM branches WHERE id=b.branch_id) OR m.deleted_at IS NOT NULL OR m.mime_type NOT IN ('image/jpeg','image/png','image/webp') OR m.size_bytes NOT BETWEEN 1 AND 8388608 THEN
  RAISE EXCEPTION 'Review photo scope is invalid' USING ERRCODE='23514';
 END IF;
 IF NEW.review_id IS NOT NULL THEN
  SELECT * INTO r FROM reviews WHERE id=NEW.review_id FOR UPDATE;
  IF r.id IS NULL OR r.booking_id IS DISTINCT FROM b.id OR r.customer_id IS DISTINCT FROM b.customer_id OR (SELECT count(*) FROM review_photos WHERE review_id=r.id AND id<>NEW.id)>=5 THEN
   RAISE EXCEPTION 'Review photo association is invalid' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER review_photo_guard BEFORE INSERT OR UPDATE OR DELETE ON review_photos FOR EACH ROW EXECUTE FUNCTION review_photo_guard();
