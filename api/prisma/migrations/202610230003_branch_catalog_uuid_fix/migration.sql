-- The first HCMC catalog import used MD5-shaped UUIDs. Replace IDs that do
-- not satisfy the UUID version/variant validation used by HTTP DTOs.
CREATE TEMP TABLE _province_rekey AS
SELECT id AS old_id, gen_random_uuid() AS new_id, name, created_at, updated_at
FROM provinces
WHERE code = 'HCM' AND id::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';

INSERT INTO provinces (id, code, name, created_at, updated_at)
SELECT new_id, 'HCM-UUID-FIX', name, created_at, updated_at FROM _province_rekey;
UPDATE districts d SET province_id = r.new_id FROM _province_rekey r WHERE d.province_id = r.old_id;
UPDATE wards w SET province_id = r.new_id FROM _province_rekey r WHERE w.province_id = r.old_id;
DELETE FROM provinces p USING _province_rekey r WHERE p.id = r.old_id;
UPDATE provinces p SET code = 'HCM' FROM _province_rekey r WHERE p.id = r.new_id;

CREATE TEMP TABLE _ward_rekey AS
SELECT w.id AS old_id, gen_random_uuid() AS new_id, w.province_id, w.code, w.name, w.created_at, w.updated_at
FROM wards w JOIN provinces p ON p.id = w.province_id
WHERE p.code = 'HCM' AND w.id::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';

INSERT INTO wards (id, province_id, code, name, created_at, updated_at)
SELECT new_id, province_id, code || '-uuid-fix', name, created_at, updated_at FROM _ward_rekey;
UPDATE branches b SET ward_id = r.new_id FROM _ward_rekey r WHERE b.ward_id = r.old_id;
DELETE FROM wards w USING _ward_rekey r WHERE w.id = r.old_id;
UPDATE wards w SET code = r.code FROM _ward_rekey r WHERE w.id = r.new_id;
