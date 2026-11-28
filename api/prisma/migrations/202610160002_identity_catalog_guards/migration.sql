BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE FUNCTION mvp48_fail(rule_name text, detail text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%', detail USING ERRCODE = '23514', CONSTRAINT = rule_name;
END $$;

CREATE UNIQUE INDEX user_roles_global_scope_unique ON user_roles(user_id, role_id)
  WHERE business_id IS NULL AND branch_id IS NULL;
CREATE UNIQUE INDEX user_roles_business_scope_unique ON user_roles(user_id, role_id, business_id)
  WHERE business_id IS NOT NULL AND branch_id IS NULL;
CREATE UNIQUE INDEX user_roles_branch_scope_unique ON user_roles(user_id, role_id, business_id, branch_id)
  WHERE branch_id IS NOT NULL;

CREATE FUNCTION mvp48_role_scope() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE role_code "RoleCode"; tenant uuid; owner_user uuid;
BEGIN
  -- A parent write serializes account separation even under repeatable-read snapshots.
  UPDATE users SET updated_at = updated_at WHERE id = NEW.user_id;
  SELECT code INTO role_code FROM roles WHERE id = NEW.role_id;
  IF role_code IS NULL THEN RETURN NEW; END IF; -- Ordinary FK reports unknown roles.
  IF role_code IN ('CUSTOMER','PLATFORM_ADMIN') THEN
    IF NEW.business_id IS NOT NULL OR NEW.branch_id IS NOT NULL THEN
      PERFORM mvp48_fail('mvp48_role_scope', 'Global role cannot carry tenant scope');
    END IF;
  ELSIF role_code = 'BUSINESS_OWNER' THEN
    IF NEW.business_id IS NULL OR NEW.branch_id IS NOT NULL THEN
      PERFORM mvp48_fail('mvp48_role_scope', 'Owner role requires business-only scope');
    END IF;
    SELECT p.user_id INTO owner_user FROM businesses b JOIN business_owner_profiles p ON p.id=b.owner_id WHERE b.id=NEW.business_id;
    IF owner_user IS NOT NULL AND owner_user <> NEW.user_id THEN
      PERFORM mvp48_fail('mvp48_owner_grant', 'Owner grant does not match the recorded business owner');
    END IF;
  ELSE
    IF NEW.business_id IS NULL OR NEW.branch_id IS NULL THEN
      PERFORM mvp48_fail('mvp48_role_scope', 'Receptionist role requires business and branch');
    END IF;
    SELECT business_id INTO tenant FROM branches WHERE id=NEW.branch_id;
    IF tenant IS NOT NULL AND tenant <> NEW.business_id THEN
      PERFORM mvp48_fail('mvp48_role_scope', 'Receptionist branch belongs to another tenant');
    END IF;
  END IF;
  IF (role_code='CUSTOMER' AND EXISTS(SELECT 1 FROM business_owner_profiles WHERE user_id=NEW.user_id))
    OR (role_code<>'CUSTOMER' AND EXISTS(SELECT 1 FROM customer_profiles WHERE user_id=NEW.user_id)) THEN
    PERFORM mvp48_fail('mvp48_account_separation', 'Role conflicts with the account profile');
  END IF;
  IF EXISTS (SELECT 1 FROM user_roles g JOIN roles r ON r.id=g.role_id
      WHERE g.user_id=NEW.user_id AND g.id<>NEW.id
      AND ((role_code='CUSTOMER' AND r.code<>'CUSTOMER') OR (role_code<>'CUSTOMER' AND r.code='CUSTOMER'))) THEN
    PERFORM mvp48_fail('mvp48_account_separation', 'Customer and operational role accounts must remain separate');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER user_roles_scope BEFORE INSERT OR UPDATE ON user_roles FOR EACH ROW EXECUTE FUNCTION mvp48_role_scope();

CREATE FUNCTION mvp48_profile_separation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    PERFORM mvp48_fail('mvp48_scope_immutable', 'Profile account identity cannot change');
  END IF;
  UPDATE users SET updated_at=updated_at WHERE id=NEW.user_id;
  IF (TG_TABLE_NAME='customer_profiles' AND EXISTS(SELECT 1 FROM business_owner_profiles WHERE user_id=NEW.user_id))
     OR (TG_TABLE_NAME='business_owner_profiles' AND EXISTS(SELECT 1 FROM customer_profiles WHERE user_id=NEW.user_id))
     OR (TG_TABLE_NAME='customer_profiles' AND EXISTS(SELECT 1 FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=NEW.user_id AND r.code<>'CUSTOMER'))
     OR (TG_TABLE_NAME='business_owner_profiles' AND EXISTS(SELECT 1 FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=NEW.user_id AND r.code='CUSTOMER')) THEN
    PERFORM mvp48_fail('mvp48_account_separation', 'Customer and Owner profiles cannot share an account');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customer_profiles_separation BEFORE INSERT OR UPDATE ON customer_profiles FOR EACH ROW EXECUTE FUNCTION mvp48_profile_separation();
CREATE TRIGGER owner_profiles_separation BEFORE INSERT OR UPDATE ON business_owner_profiles FOR EACH ROW EXECUTE FUNCTION mvp48_profile_separation();
CREATE FUNCTION mvp48_role_code_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.code IS DISTINCT FROM OLD.code THEN PERFORM mvp48_fail('mvp48_role_code_immutable','Role codes are immutable'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER role_code_immutable BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION mvp48_role_code_immutable();

ALTER TABLE branches ADD CONSTRAINT branch_timezone CHECK(timezone='Asia/Ho_Chi_Minh');
ALTER TABLE services ADD CONSTRAINT service_price_duration CHECK(price>=0 AND duration_minutes>0);
ALTER TABLE service_variants ADD CONSTRAINT variant_price_duration CHECK(price>=0 AND duration_minutes>0);
ALTER TABLE combos ADD CONSTRAINT combo_price CHECK(price>=0);
ALTER TABLE combo_services ADD CONSTRAINT combo_member_shape CHECK(quantity>0 AND sort_order>=0);
ALTER TABLE branch_working_hours ADD CONSTRAINT branch_hours_shape CHECK(day_of_week BETWEEN 0 AND 6 AND (
  (is_off AND open_minute IS NULL AND close_minute IS NULL) OR
  (NOT is_off AND open_minute IS NOT NULL AND close_minute IS NOT NULL AND open_minute>=0 AND close_minute<=1440 AND close_minute>open_minute)));
ALTER TABLE branch_holidays ADD CONSTRAINT holiday_hours_shape CHECK(
  (mode='CLOSED' AND open_minute IS NULL AND close_minute IS NULL) OR
  (mode='OVERRIDE' AND open_minute IS NOT NULL AND close_minute IS NOT NULL AND open_minute>=0 AND close_minute<=1440 AND close_minute>open_minute));
ALTER TABLE staff_working_hours ADD CONSTRAINT staff_hours_shape CHECK(day_of_week BETWEEN 0 AND 6 AND (
  (is_off AND start_minute IS NULL AND end_minute IS NULL) OR
  (NOT is_off AND start_minute IS NOT NULL AND end_minute IS NOT NULL AND start_minute>=0 AND end_minute<=1440 AND end_minute>start_minute)));
ALTER TABLE staff_working_hours ADD CONSTRAINT staff_hours_no_overlap EXCLUDE USING gist (
  staff_id WITH =, day_of_week WITH =,
  (CASE WHEN is_off THEN int4range(0,1440,'[)') ELSE int4range(start_minute,end_minute,'[)') END) WITH &&);
ALTER TABLE staff_time_offs ADD CONSTRAINT staff_time_off_interval CHECK(ends_at>starts_at);
ALTER TABLE staff_time_offs ADD CONSTRAINT staff_time_off_no_overlap EXCLUDE USING gist(staff_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&);
ALTER TABLE branch_booking_policies ADD CONSTRAINT booking_policy_ranges CHECK(
  lead_time_minutes>=0 AND booking_horizon_days>0 AND pending_hold_minutes>0 AND cancellation_hours>=0 AND reschedule_hours>=0
  AND early_check_in_minutes>=0 AND no_show_grace_minutes>=0 AND default_buffer_minutes>=0 AND max_future_bookings>0 AND max_pending_bookings>0);

CREATE FUNCTION mvp48_catalog_scope() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a uuid; b uuid; variant_service uuid;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'businesses' THEN
      IF TG_OP='UPDATE' AND NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN PERFORM mvp48_fail('mvp48_scope_immutable','Business ownership transfer is outside MVP'); END IF;
    WHEN 'branches' THEN
      IF TG_OP='UPDATE' AND NEW.business_id IS DISTINCT FROM OLD.business_id THEN PERFORM mvp48_fail('mvp48_scope_immutable','Branch tenant cannot change'); END IF;
    WHEN 'service_categories' THEN
      IF TG_OP='UPDATE' AND NEW.business_id IS DISTINCT FROM OLD.business_id THEN PERFORM mvp48_fail('mvp48_scope_immutable','Category tenant cannot change'); END IF;
    WHEN 'services' THEN
      IF TG_OP='UPDATE' AND NEW.branch_id IS DISTINCT FROM OLD.branch_id THEN PERFORM mvp48_fail('mvp48_scope_immutable','Service branch cannot change'); END IF;
      SELECT business_id INTO a FROM branches WHERE id=NEW.branch_id;
      SELECT business_id INTO b FROM service_categories WHERE id=NEW.category_id;
      IF a IS NOT NULL AND b IS NOT NULL AND a<>b THEN PERFORM mvp48_fail('mvp48_service_tenant','Service category belongs to another tenant'); END IF;
    WHEN 'service_variants' THEN
      IF TG_OP='UPDATE' AND NEW.service_id IS DISTINCT FROM OLD.service_id THEN PERFORM mvp48_fail('mvp48_scope_immutable','Variant service cannot change'); END IF;
    WHEN 'combos' THEN
      IF TG_OP='UPDATE' AND NEW.branch_id IS DISTINCT FROM OLD.branch_id THEN PERFORM mvp48_fail('mvp48_scope_immutable','Combo branch cannot change'); END IF;
    WHEN 'staff_services' THEN
      IF NEW.active THEN
        PERFORM id FROM staff_profiles WHERE id=NEW.staff_id FOR UPDATE;
        SELECT branch_id INTO a FROM staff_profiles WHERE id=NEW.staff_id;
        SELECT branch_id INTO b FROM services WHERE id=NEW.service_id;
        IF a IS NOT NULL AND b IS NOT NULL AND a<>b THEN PERFORM mvp48_fail('mvp48_staff_qualification','Active qualification must match staff and service branch'); END IF;
      END IF;
    WHEN 'combo_services' THEN
      SELECT branch_id INTO a FROM combos WHERE id=NEW.combo_id;
      SELECT branch_id INTO b FROM services WHERE id=NEW.service_id;
      IF a IS NOT NULL AND b IS NOT NULL AND a<>b THEN PERFORM mvp48_fail('mvp48_combo_branch','Combo member belongs to another branch'); END IF;
      IF NEW.variant_id IS NOT NULL THEN
        SELECT service_id INTO variant_service FROM service_variants WHERE id=NEW.variant_id;
        IF variant_service IS NOT NULL AND variant_service<>NEW.service_id THEN PERFORM mvp48_fail('mvp48_variant_service','Combo variant belongs to another service'); END IF;
      END IF;
    WHEN 'staff_profiles' THEN
      IF TG_OP='UPDATE' AND NEW.branch_id IS DISTINCT FROM OLD.branch_id THEN
        IF EXISTS(SELECT 1 FROM staff_services q JOIN services s ON s.id=q.service_id WHERE q.staff_id=NEW.id AND q.active AND s.branch_id<>NEW.branch_id)
          OR EXISTS(SELECT 1 FROM booking_services i JOIN bookings v ON v.id=i.booking_id WHERE i.staff_id=NEW.id AND v.status IN ('PENDING','CONFIRMED','CHECKED_IN')) THEN
          PERFORM mvp48_fail('mvp48_staff_transfer','Resolve active qualifications/reservations before transferring a staff resource');
        END IF;
      END IF;
  END CASE;
  RETURN NEW;
END $$;
CREATE TRIGGER business_scope BEFORE INSERT OR UPDATE ON businesses FOR EACH ROW EXECUTE FUNCTION mvp48_catalog_scope();
CREATE TRIGGER branch_scope BEFORE INSERT OR UPDATE ON branches FOR EACH ROW EXECUTE FUNCTION mvp48_catalog_scope();
CREATE TRIGGER category_scope BEFORE INSERT OR UPDATE ON service_categories FOR EACH ROW EXECUTE FUNCTION mvp48_catalog_scope();
CREATE TRIGGER service_scope BEFORE INSERT OR UPDATE ON services FOR EACH ROW EXECUTE FUNCTION mvp48_catalog_scope();
CREATE TRIGGER variant_scope BEFORE INSERT OR UPDATE ON service_variants FOR EACH ROW EXECUTE FUNCTION mvp48_catalog_scope();
CREATE TRIGGER combo_scope BEFORE INSERT OR UPDATE ON combos FOR EACH ROW EXECUTE FUNCTION mvp48_catalog_scope();
CREATE TRIGGER qualification_scope BEFORE INSERT OR UPDATE ON staff_services FOR EACH ROW EXECUTE FUNCTION mvp48_catalog_scope();
CREATE TRIGGER combo_member_scope BEFORE INSERT OR UPDATE ON combo_services FOR EACH ROW EXECUTE FUNCTION mvp48_catalog_scope();
CREATE TRIGGER staff_transfer_scope BEFORE INSERT OR UPDATE ON staff_profiles FOR EACH ROW EXECUTE FUNCTION mvp48_catalog_scope();
COMMIT;
