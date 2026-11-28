BEGIN;
ALTER TABLE reviews ADD CONSTRAINT review_rating CHECK(rating BETWEEN 1 AND 5);
ALTER TABLE review_service_ratings ADD CONSTRAINT review_item_rating CHECK(rating BETWEEN 1 AND 5);
CREATE FUNCTION mvp48_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE; review_booking uuid; assigned_staff uuid; item_booking uuid;
BEGIN
 IF TG_TABLE_NAME='reviews' THEN
  IF TG_OP='UPDATE' AND ROW(NEW.booking_id,NEW.customer_id) IS DISTINCT FROM ROW(OLD.booking_id,OLD.customer_id) THEN
   PERFORM mvp48_fail('mvp48_review_identity','Review booking and author cannot change');
  END IF;
  SELECT * INTO b FROM bookings WHERE id=NEW.booking_id FOR SHARE;
  IF b.status IS DISTINCT FROM 'COMPLETED' OR b.customer_id IS DISTINCT FROM NEW.customer_id THEN
   PERFORM mvp48_fail('mvp48_review_author','Review author must own a completed booking');
  END IF;
 ELSE
  IF TG_OP='UPDATE' AND ROW(NEW.review_id,NEW.booking_service_id,NEW.staff_id) IS DISTINCT FROM ROW(OLD.review_id,OLD.booking_service_id,OLD.staff_id) THEN
   PERFORM mvp48_fail('mvp48_review_identity','Rated item, review and staff cannot change');
  END IF;
  SELECT booking_id INTO review_booking FROM reviews WHERE id=NEW.review_id FOR SHARE;
  SELECT booking_id,staff_id INTO item_booking,assigned_staff FROM booking_services WHERE id=NEW.booking_service_id FOR SHARE;
  IF review_booking IS NULL OR item_booking IS DISTINCT FROM review_booking OR assigned_staff IS DISTINCT FROM NEW.staff_id THEN
   PERFORM mvp48_fail('mvp48_review_item','Rating must bind the reviewed booking item and its assigned staff');
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER review_guard BEFORE INSERT OR UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION mvp48_review_guard();
CREATE TRIGGER review_item_guard BEFORE INSERT OR UPDATE ON review_service_ratings FOR EACH ROW EXECUTE FUNCTION mvp48_review_guard();
COMMIT;
