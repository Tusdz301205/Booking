-- Each retained UNIQUE index covers the same key as the redundant plain index.
-- Fail before dropping anything if an installation has changed either index.
-- Preserve every UNIQUE constraint and foreign key; do not use CASCADE.
BEGIN;
DO $$
DECLARE pair record; equivalent boolean;
BEGIN
  FOR pair IN SELECT * FROM (VALUES
    ('customer_profiles_user_id_idx','customer_profiles_user_id_key'),
    ('business_owner_profiles_user_id_idx','business_owner_profiles_user_id_key'),
    ('branch_booking_policies_branch_id_idx','branch_booking_policies_branch_id_key'),
    ('booking_contacts_booking_id_idx','booking_contacts_booking_id_key'),
    ('reviews_booking_id_idx','reviews_booking_id_key'),
    ('review_service_ratings_booking_service_id_idx','review_service_ratings_booking_service_id_key'),
    ('notification_outboxs_notification_id_idx','notification_outboxs_notification_id_key'),
    ('booking_violation_events_source_request_id_idx','booking_violation_events_source_request_id_key'),
    ('customer_booking_policies_trigger_event_id_idx','customer_booking_policies_trigger_event_id_key')
  ) AS targets(discard_name,keep_name) LOOP
    SELECT NOT d.indisunique AND NOT d.indisclustered AND k.indisunique
      AND d.indisvalid AND d.indisready AND k.indisvalid AND k.indisready
      AND d.indrelid=k.indrelid AND d.indkey=k.indkey
      AND d.indnkeyatts=k.indnkeyatts AND d.indnatts=k.indnatts
      AND d.indclass=k.indclass AND d.indcollation=k.indcollation AND d.indoption=k.indoption
      AND d.indpred IS NULL AND k.indpred IS NULL AND d.indexprs IS NULL AND k.indexprs IS NULL
    INTO equivalent FROM pg_index d JOIN pg_index k ON k.indexrelid=to_regclass(pair.keep_name)
    WHERE d.indexrelid=to_regclass(pair.discard_name);
    IF NOT COALESCE(equivalent,false) THEN
      RAISE EXCEPTION 'Expected redundant index pair is not equivalent: %',pair.discard_name;
    END IF;
  END LOOP;
END $$;
DROP INDEX "customer_profiles_user_id_idx";
DROP INDEX "business_owner_profiles_user_id_idx";
DROP INDEX "branch_booking_policies_branch_id_idx";
DROP INDEX "booking_contacts_booking_id_idx";
DROP INDEX "reviews_booking_id_idx";
DROP INDEX "review_service_ratings_booking_service_id_idx";
DROP INDEX "notification_outboxs_notification_id_idx";
DROP INDEX "booking_violation_events_source_request_id_idx";
DROP INDEX "customer_booking_policies_trigger_event_id_idx";
COMMIT;
