BEGIN;
-- Do not edit the applied identity migration. Lock-only serialization is not
-- sufficient when a transfer established a REPEATABLE READ snapshot first.
-- Write the shared parent tuple so PostgreSQL rejects stale-snapshot transfers.
CREATE FUNCTION mvp48_qualification_write_fence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.active THEN
    UPDATE staff_profiles SET updated_at=updated_at WHERE id=NEW.staff_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER qualification_write_fence BEFORE INSERT OR UPDATE ON staff_services
  FOR EACH ROW EXECUTE FUNCTION mvp48_qualification_write_fence();
COMMIT;
