BEGIN;
ALTER TABLE service_categories ADD COLUMN cover_media_id uuid;
ALTER TABLE service_categories ADD CONSTRAINT service_categories_cover_media_id_fkey
  FOREIGN KEY (cover_media_id) REFERENCES media_files(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX service_categories_cover_media_id_idx ON service_categories(cover_media_id);

CREATE FUNCTION glowme_category_cover_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m media_files%ROWTYPE;
BEGIN
  -- Match media delivery's FOR SHARE fence when replacing/removing a cover.
  IF TG_OP='UPDATE' AND OLD.cover_media_id IS NOT NULL THEN
    UPDATE media_files SET updated_at=updated_at WHERE id=OLD.cover_media_id;
  END IF;
  IF TG_OP='UPDATE' AND NEW.cover_media_id IS NOT DISTINCT FROM OLD.cover_media_id
     AND NEW.business_id IS NOT DISTINCT FROM OLD.business_id THEN RETURN NEW; END IF;
  IF NEW.cover_media_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO m FROM media_files WHERE id=NEW.cover_media_id FOR SHARE;
  IF NOT FOUND OR m.business_id IS DISTINCT FROM NEW.business_id OR m.purpose <> 'PROMOTIONAL'
     OR m.deleted_at IS NOT NULL OR m.mime_type NOT IN ('image/png','image/jpeg','image/webp') THEN
    PERFORM mvp48_fail('glowme_category_cover_scope','Category cover must be a live promotional image from the same business');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER category_cover_guard BEFORE INSERT OR UPDATE OF cover_media_id,business_id,deleted_at
  ON service_categories FOR EACH ROW EXECUTE FUNCTION glowme_category_cover_guard();

-- Initial cover comes from this category's existing public service gallery.
-- No asset is copied, published or inferred from the category's name.
UPDATE service_categories c SET cover_media_id = chosen.media_id
FROM (
  SELECT DISTINCT ON (s.category_id) s.category_id, m.id AS media_id
  FROM services s JOIN service_categories cat ON cat.id=s.category_id
  JOIN branches b ON b.id=s.branch_id AND b.business_id=cat.business_id
  JOIN businesses biz ON biz.id=b.business_id
  LEFT JOIN districts d ON d.id=b.district_id LEFT JOIN provinces dp ON dp.id=d.province_id
  LEFT JOIN wards w ON w.id=b.ward_id LEFT JOIN provinces wp ON wp.id=w.province_id
  JOIN service_images i ON i.service_id=s.id
  JOIN media_files m ON m.id=i.media_id AND m.business_id=cat.business_id
  WHERE cat.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status='ACTIVE' AND s.is_bookable
    AND b.deleted_at IS NULL AND b.status='APPROVED' AND biz.deleted_at IS NULL AND biz.status='APPROVED'
    AND (dp.code='HCM' OR wp.code='HCM')
    AND i.deleted_at IS NULL AND i.image_type='PROMOTIONAL' AND i.visibility='PUBLIC'
    AND m.deleted_at IS NULL AND m.purpose='PROMOTIONAL' AND m.visibility='PUBLIC'
    AND m.mime_type IN ('image/png','image/jpeg','image/webp') AND (m.branch_id IS NULL OR m.branch_id=b.id)
  ORDER BY s.category_id,i.sort_order,s.id::text,i.id::text
) chosen WHERE c.id=chosen.category_id AND c.cover_media_id IS NULL;
COMMIT;
