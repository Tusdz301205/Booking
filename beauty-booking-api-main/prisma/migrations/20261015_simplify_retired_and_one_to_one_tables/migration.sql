BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='90s';

-- Lock before fingerprint validation to cover retired rows and close write races.
LOCK TABLE "archive_health_20260919"."booking_health_records",
 "archive_health_20260919"."consent_events",
 "archive_health_20260919"."consultation_form_fields",
 "archive_health_20260919"."consultation_form_templates",
 "archive_health_20260919"."consultation_form_versions",
 "archive_health_20260919"."consultation_submissions",
 "archive_health_20260919"."health_record_access_logs",
 "archive_health_20260919"."sensitive_answers",
 "archive_health_20260919"."sensitive_break_glass_grants",
 "archive_health_20260919"."sensitive_consents",
 "archive_health_20260919"."sensitive_data_access_events",
 "archive_health_20260919"."service_consultation_requirements",
 "public"."account_tokens",
 "public"."appointment_change_requests",
 "public"."archive_20260829_attendance_events",
 "public"."archive_20260829_attendance_exception_requests",
 "public"."archive_20260829_attendance_qr_tokens",
 "public"."archive_20260829_attendance_qr_uses",
 "public"."archive_20260829_branch_attendance_policies",
 "public"."archive_20260829_branch_onboarding_progress",
 "public"."archive_20260829_compensation_adjustments",
 "public"."archive_20260829_compensation_assignments",
 "public"."archive_20260829_compensation_entries",
 "public"."archive_20260829_compensation_rules",
 "public"."archive_20260829_pay_run_items",
 "public"."archive_20260829_pay_runs",
 "public"."archive_20260829_permissions",
 "public"."archive_20260829_platform_settings",
 "public"."archive_20260829_role_permissions",
 "public"."archive_20260829_special_working_days",
 "public"."archive_20260829_staff_attendances",
 "public"."archive_20260829_staff_availabilities",
 "public"."archive_20260829_staff_breaks",
 "public"."archive_20260829_staff_leaves",
 "public"."archive_20260829_staff_profiles_on_leave",
 "public"."archive_20260829_staff_schedule_change_requests",
 "public"."archive_20260829_staff_schedule_segments",
 "public"."archive_20260829_staff_schedule_versions",
 "public"."archive_20260829_staff_working_hours",
 "public"."archive_20260829_timesheet_adjustments",
 "public"."archive_20260829_timesheets",
 "public"."archive_20260829_user_permissions",
 "public"."archive_20260911_staff_profiles_on_leave",
 "public"."archive_20260915_manager_retirement",
 "public"."audit_logs",
 "public"."booking_actual_time_grants",
 "public"."booking_contacts",
 "public"."booking_service_actual_time_corrections",
 "public"."booking_service_adjustments",
 "public"."booking_services",
 "public"."booking_status_histories",
 "public"."booking_violation_events",
 "public"."bookings",
 "public"."branch_booking_policies",
 "public"."branch_document_versions",
 "public"."branch_documents",
 "public"."branch_holidays",
 "public"."branch_images",
 "public"."branch_onboarding_progress",
 "public"."branch_review_events",
 "public"."branch_review_requests",
 "public"."branch_state_transitions",
 "public"."branch_working_hours",
 "public"."branches",
 "public"."business_comments",
 "public"."business_document_versions",
 "public"."business_documents",
 "public"."business_images",
 "public"."business_owner_profiles",
 "public"."business_review_events",
 "public"."business_services",
 "public"."businesses",
 "public"."cancellation_policies",
 "public"."canonical_services",
 "public"."cash_movements",
 "public"."cash_shifts",
 "public"."combo_images",
 "public"."combo_services",
 "public"."combos",
 "public"."customer_booking_policies",
 "public"."customer_business_segments",
 "public"."customer_profiles",
 "public"."customer_saved_services",
 "public"."customer_vouchers",
 "public"."data_subject_requests",
 "public"."device_tokens",
 "public"."districts",
 "public"."document_review_events",
 "public"."financial_ledger_entries",
 "public"."invoice_events",
 "public"."invoice_information_requests",
 "public"."invoice_lines",
 "public"."invoices",
 "public"."legacy_role_migration_audit",
 "public"."legacy_role_reference_audit",
 "public"."legacy_service_category_migration_audit",
 "public"."legal_entity_versions",
 "public"."loyalty_accounts",
 "public"."loyalty_rules",
 "public"."loyalty_transactions",
 "public"."marketing_preferences",
 "public"."media_files",
 "public"."notification_outbox",
 "public"."notifications",
 "public"."operational_impact_cases",
 "public"."operational_impact_items",
 "public"."overbooking_overrides",
 "public"."ownership_history",
 "public"."ownership_transfers",
 "public"."package_installments",
 "public"."package_purchases",
 "public"."package_session_entitlements",
 "public"."payment_intents",
 "public"."payment_policies",
 "public"."payment_policy_snapshots",
 "public"."payment_transactions",
 "public"."payments",
 "public"."payout_account_versions",
 "public"."permissions",
 "public"."platform_fee_adjustments",
 "public"."platform_fee_entries",
 "public"."platform_settings",
 "public"."platform_statement_lines",
 "public"."platform_statements",
 "public"."price_adjustments",
 "public"."pricing_snapshots",
 "public"."privacy_export_packages",
 "public"."promotion_branches",
 "public"."promotion_businesses",
 "public"."promotion_combos",
 "public"."promotion_redemptions",
 "public"."promotion_services",
 "public"."promotions",
 "public"."provinces",
 "public"."recurring_booking_plans",
 "public"."refund_allocations",
 "public"."refund_requests",
 "public"."review_appeals",
 "public"."review_moderation_events",
 "public"."review_reports",
 "public"."review_service_ratings",
 "public"."reviews",
 "public"."role_permissions",
 "public"."roles",
 "public"."salon_members",
 "public"."salon_trust_snapshots",
 "public"."service_categories",
 "public"."service_dependencies",
 "public"."service_images",
 "public"."service_price_rules",
 "public"."service_variants",
 "public"."services",
 "public"."special_working_days",
 "public"."staff_branch_assignments",
 "public"."staff_images",
 "public"."staff_invitations",
 "public"."staff_profiles",
 "public"."staff_services",
 "public"."treatment_packages",
 "public"."trust_actions",
 "public"."user_permissions",
 "public"."user_roles",
 "public"."user_sessions",
 "public"."users",
 "public"."voucher_branch_scopes",
 "public"."voucher_combo_scopes",
 "public"."voucher_redemptions",
 "public"."voucher_service_scopes",
 "public"."vouchers",
 "public"."waitlist_entries" IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE t RECORD; n BIGINT; fingerprint TEXT; snapshot TEXT := ''; expected TEXT;
BEGIN
 expected := current_setting('beautybook.simplification_snapshot', true);
 IF expected IS NOT NULL AND expected <> '' THEN
  FOR t IN SELECT schemaname,tablename FROM pg_tables
    WHERE schemaname NOT IN ('pg_catalog','information_schema') AND tablename <> '_prisma_migrations'
    ORDER BY schemaname COLLATE "C",tablename COLLATE "C"
  LOOP
   EXECUTE format($q$SELECT count(*),md5(coalesce(string_agg(to_jsonb(r)::text,',' ORDER BY to_jsonb(r)::text),'')) FROM %I.%I r$q$,t.schemaname,t.tablename) INTO n,fingerprint;
   snapshot := snapshot || t.schemaname || '.' || t.tablename || ':' || n || ':' || fingerprint || ';';
  END LOOP;
  IF md5(snapshot) <> expected THEN
   RAISE EXCEPTION 'Data changed since the verified backup, including retired tables. Stop and repeat backup/rehearsal';
  END IF;
 END IF;
END $$;

-- Retired functionality cleanup. A verified external backup is required.
-- New empty legacy feature tables must stay empty; never silently delete new data.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public."waitlist_entries") THEN RAISE EXCEPTION 'Retired table waitlist_entries is no longer empty; review data before migration'; END IF;
  IF EXISTS (SELECT 1 FROM public."loyalty_rules") THEN RAISE EXCEPTION 'Retired table loyalty_rules is no longer empty; review data before migration'; END IF;
  IF EXISTS (SELECT 1 FROM public."loyalty_accounts") THEN RAISE EXCEPTION 'Retired table loyalty_accounts is no longer empty; review data before migration'; END IF;
  IF EXISTS (SELECT 1 FROM public."loyalty_transactions") THEN RAISE EXCEPTION 'Retired table loyalty_transactions is no longer empty; review data before migration'; END IF;
  IF EXISTS (SELECT 1 FROM public."invoices") THEN RAISE EXCEPTION 'Retired table invoices is no longer empty; review data before migration'; END IF;
  IF EXISTS (SELECT 1 FROM public."invoice_information_requests") THEN RAISE EXCEPTION 'Retired table invoice_information_requests is no longer empty; review data before migration'; END IF;
  IF EXISTS (SELECT 1 FROM public."invoice_lines") THEN RAISE EXCEPTION 'Retired table invoice_lines is no longer empty; review data before migration'; END IF;
  IF EXISTS (SELECT 1 FROM public."invoice_events") THEN RAISE EXCEPTION 'Retired table invoice_events is no longer empty; review data before migration'; END IF;
END $$;

-- RESTRICT rejects any dependency outside this explicit set.
DROP TABLE "archive_health_20260919"."booking_health_records",
  "archive_health_20260919"."consent_events",
  "archive_health_20260919"."consultation_form_fields",
  "archive_health_20260919"."consultation_form_templates",
  "archive_health_20260919"."consultation_form_versions",
  "archive_health_20260919"."consultation_submissions",
  "archive_health_20260919"."health_record_access_logs",
  "archive_health_20260919"."sensitive_answers",
  "archive_health_20260919"."sensitive_break_glass_grants",
  "archive_health_20260919"."sensitive_consents",
  "archive_health_20260919"."sensitive_data_access_events",
  "archive_health_20260919"."service_consultation_requirements",
  "public"."archive_20260829_attendance_events",
  "public"."archive_20260829_attendance_exception_requests",
  "public"."archive_20260829_attendance_qr_tokens",
  "public"."archive_20260829_attendance_qr_uses",
  "public"."archive_20260829_branch_attendance_policies",
  "public"."archive_20260829_branch_onboarding_progress",
  "public"."archive_20260829_compensation_adjustments",
  "public"."archive_20260829_compensation_assignments",
  "public"."archive_20260829_compensation_entries",
  "public"."archive_20260829_compensation_rules",
  "public"."archive_20260829_pay_run_items",
  "public"."archive_20260829_pay_runs",
  "public"."archive_20260829_permissions",
  "public"."archive_20260829_platform_settings",
  "public"."archive_20260829_role_permissions",
  "public"."archive_20260829_special_working_days",
  "public"."archive_20260829_staff_attendances",
  "public"."archive_20260829_staff_availabilities",
  "public"."archive_20260829_staff_breaks",
  "public"."archive_20260829_staff_leaves",
  "public"."archive_20260829_staff_profiles_on_leave",
  "public"."archive_20260829_staff_schedule_change_requests",
  "public"."archive_20260829_staff_schedule_segments",
  "public"."archive_20260829_staff_schedule_versions",
  "public"."archive_20260829_staff_working_hours",
  "public"."archive_20260829_timesheet_adjustments",
  "public"."archive_20260829_timesheets",
  "public"."archive_20260829_user_permissions",
  "public"."archive_20260911_staff_profiles_on_leave",
  "public"."archive_20260915_manager_retirement",
  "public"."cash_movements",
  "public"."cash_shifts",
  "public"."legacy_role_migration_audit",
  "public"."legacy_role_reference_audit",
  "public"."legacy_service_category_migration_audit",
  "public"."waitlist_entries",
  "public"."loyalty_rules",
  "public"."loyalty_accounts",
  "public"."loyalty_transactions",
  "public"."invoices",
  "public"."invoice_information_requests",
  "public"."invoice_lines",
  "public"."invoice_events" RESTRICT;

-- Fold immutable guest contact snapshots into bookings without losing IDs/timestamps.
ALTER TABLE public.bookings
  ADD COLUMN guest_contact_id TEXT,
  ADD COLUMN guest_contact_full_name TEXT,
  ADD COLUMN guest_contact_phone TEXT,
  ADD COLUMN guest_contact_email TEXT,
  ADD COLUMN guest_contact_created_at TIMESTAMP(3);
UPDATE public.bookings b SET guest_contact_id=c.id,
  guest_contact_full_name=c.full_name, guest_contact_phone=c.phone,
  guest_contact_email=c.email, guest_contact_created_at=c.created_at
FROM public.booking_contacts c WHERE c.booking_id=b.id;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.booking_contacts c LEFT JOIN public.bookings b ON b.id=c.booking_id
 WHERE b.id IS NULL OR ROW(b.guest_contact_id,b.guest_contact_full_name,b.guest_contact_phone,b.guest_contact_email,b.guest_contact_created_at)
 IS DISTINCT FROM ROW(c.id,c.full_name,c.phone,c.email,c.created_at))
 THEN RAISE EXCEPTION 'Guest contact backfill mismatch'; END IF;
END $$;
CREATE UNIQUE INDEX bookings_guest_contact_id_key ON public.bookings(guest_contact_id);
CREATE INDEX bookings_guest_contact_phone_idx ON public.bookings(guest_contact_phone);
ALTER TABLE public.bookings ADD CONSTRAINT booking_guest_contact_complete CHECK (
 (guest_contact_id IS NULL AND guest_contact_full_name IS NULL AND guest_contact_phone IS NULL AND guest_contact_email IS NULL AND guest_contact_created_at IS NULL)
 OR (guest_contact_id IS NOT NULL AND guest_contact_full_name IS NOT NULL AND guest_contact_created_at IS NOT NULL));
DROP TABLE public.booking_contacts RESTRICT;

-- Integration artifact only. Apply after backup, with all application writers stopped.

LOCK TABLE branches, branch_onboarding_progress, branch_booking_policies IN ACCESS EXCLUSIVE MODE;

ALTER TABLE "branches"
  ADD COLUMN "onboarding_id" TEXT,
  ADD COLUMN "onboarding_current_step" INTEGER,
  ADD COLUMN "onboarding_completed_steps" JSONB,
  ADD COLUMN "onboarding_draft_data" JSONB,
  ADD COLUMN "onboarding_created_at" TIMESTAMP(3),
  ADD COLUMN "onboarding_updated_at" TIMESTAMP(3);
UPDATE "branches" AS b SET
  "onboarding_id" = c."id",
  "onboarding_current_step" = c."current_step",
  "onboarding_completed_steps" = c."completed_steps",
  "onboarding_draft_data" = c."draft_data",
  "onboarding_created_at" = c."created_at",
  "onboarding_updated_at" = c."updated_at"
FROM "branch_onboarding_progress" AS c WHERE b.id = c.branch_id;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "branch_onboarding_progress" c LEFT JOIN branches b ON b.id = c.branch_id WHERE b.id IS NULL OR b."onboarding_id" IS DISTINCT FROM c."id" OR b."onboarding_current_step" IS DISTINCT FROM c."current_step" OR b."onboarding_completed_steps" IS DISTINCT FROM c."completed_steps" OR b."onboarding_draft_data" IS DISTINCT FROM c."draft_data" OR b."onboarding_created_at" IS DISTINCT FROM c."created_at" OR b."onboarding_updated_at" IS DISTINCT FROM c."updated_at") THEN
    RAISE EXCEPTION 'Branch merge verification failed: branch_onboarding_progress';
  END IF;
END $$;
CREATE UNIQUE INDEX "branches_onboarding_id_key" ON branches ("onboarding_id");

ALTER TABLE "branches"
  ADD COLUMN "booking_policy_id" TEXT,
  ADD COLUMN "booking_policy_lead_time_minutes" INTEGER,
  ADD COLUMN "booking_policy_booking_horizon_days" INTEGER,
  ADD COLUMN "booking_policy_cancellation_hours" INTEGER,
  ADD COLUMN "booking_policy_reschedule_hours" INTEGER,
  ADD COLUMN "booking_policy_no_show_handling" TEXT,
  ADD COLUMN "booking_policy_early_check_in_minutes" INTEGER,
  ADD COLUMN "booking_policy_grace_period_minutes" INTEGER,
  ADD COLUMN "booking_policy_allow_walk_in" BOOLEAN,
  ADD COLUMN "booking_policy_allow_counter_booking" BOOLEAN,
  ADD COLUMN "booking_policy_default_buffer_minutes" INTEGER,
  ADD COLUMN "booking_policy_overbooking_enabled" BOOLEAN,
  ADD COLUMN "booking_policy_max_overbooked_slots" INTEGER,
  ADD COLUMN "booking_policy_deposit_policy" JSONB,
  ADD COLUMN "booking_policy_confirmed_at" TIMESTAMP(3),
  ADD COLUMN "booking_policy_created_at" TIMESTAMP(3),
  ADD COLUMN "booking_policy_updated_at" TIMESTAMP(3);
UPDATE "branches" AS b SET
  "booking_policy_id" = c."id",
  "booking_policy_lead_time_minutes" = c."lead_time_minutes",
  "booking_policy_booking_horizon_days" = c."booking_horizon_days",
  "booking_policy_cancellation_hours" = c."cancellation_hours",
  "booking_policy_reschedule_hours" = c."reschedule_hours",
  "booking_policy_no_show_handling" = c."no_show_handling",
  "booking_policy_early_check_in_minutes" = c."early_check_in_minutes",
  "booking_policy_grace_period_minutes" = c."grace_period_minutes",
  "booking_policy_allow_walk_in" = c."allow_walk_in",
  "booking_policy_allow_counter_booking" = c."allow_counter_booking",
  "booking_policy_default_buffer_minutes" = c."default_buffer_minutes",
  "booking_policy_overbooking_enabled" = c."overbooking_enabled",
  "booking_policy_max_overbooked_slots" = c."max_overbooked_slots",
  "booking_policy_deposit_policy" = c."deposit_policy",
  "booking_policy_confirmed_at" = c."confirmed_at",
  "booking_policy_created_at" = c."created_at",
  "booking_policy_updated_at" = c."updated_at"
FROM "branch_booking_policies" AS c WHERE b.id = c.branch_id;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "branch_booking_policies" c LEFT JOIN branches b ON b.id = c.branch_id WHERE b.id IS NULL OR b."booking_policy_id" IS DISTINCT FROM c."id" OR b."booking_policy_lead_time_minutes" IS DISTINCT FROM c."lead_time_minutes" OR b."booking_policy_booking_horizon_days" IS DISTINCT FROM c."booking_horizon_days" OR b."booking_policy_cancellation_hours" IS DISTINCT FROM c."cancellation_hours" OR b."booking_policy_reschedule_hours" IS DISTINCT FROM c."reschedule_hours" OR b."booking_policy_no_show_handling" IS DISTINCT FROM c."no_show_handling" OR b."booking_policy_early_check_in_minutes" IS DISTINCT FROM c."early_check_in_minutes" OR b."booking_policy_grace_period_minutes" IS DISTINCT FROM c."grace_period_minutes" OR b."booking_policy_allow_walk_in" IS DISTINCT FROM c."allow_walk_in" OR b."booking_policy_allow_counter_booking" IS DISTINCT FROM c."allow_counter_booking" OR b."booking_policy_default_buffer_minutes" IS DISTINCT FROM c."default_buffer_minutes" OR b."booking_policy_overbooking_enabled" IS DISTINCT FROM c."overbooking_enabled" OR b."booking_policy_max_overbooked_slots" IS DISTINCT FROM c."max_overbooked_slots" OR b."booking_policy_deposit_policy" IS DISTINCT FROM c."deposit_policy" OR b."booking_policy_confirmed_at" IS DISTINCT FROM c."confirmed_at" OR b."booking_policy_created_at" IS DISTINCT FROM c."created_at" OR b."booking_policy_updated_at" IS DISTINCT FROM c."updated_at") THEN
    RAISE EXCEPTION 'Branch merge verification failed: branch_booking_policies';
  END IF;
END $$;
CREATE UNIQUE INDEX "branches_booking_policy_id_key" ON branches ("booking_policy_id");

DROP TABLE "branch_onboarding_progress";
DROP TABLE "branch_booking_policies";

-- Prepared only. Root owns execution, coordinated schema rollout and backups.

LOCK TABLE customer_profiles, businesses, marketing_preferences, cancellation_policies IN ACCESS EXCLUSIVE MODE;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM marketing_preferences s LEFT JOIN customer_profiles t ON t.id=s.customer_id WHERE t.id IS NULL) THEN
    RAISE EXCEPTION 'marketing_preferences: orphan rows';
  END IF;
  IF EXISTS (SELECT customer_id FROM marketing_preferences GROUP BY customer_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'marketing_preferences: duplicate parent rows';
  END IF;
  IF EXISTS (SELECT 1 FROM cancellation_policies s LEFT JOIN businesses t ON t.id=s.business_id WHERE t.id IS NULL) THEN
    RAISE EXCEPTION 'cancellation_policies: orphan rows';
  END IF;
  IF EXISTS (SELECT business_id FROM cancellation_policies GROUP BY business_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'cancellation_policies: duplicate parent rows';
  END IF;
END $$;

ALTER TABLE customer_profiles
  ADD COLUMN marketing_id TEXT UNIQUE,
  ADD COLUMN marketing_email BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN marketing_sms BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN marketing_push BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN marketing_personalized_promotions BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN marketing_created_at TIMESTAMP(3),
  ADD COLUMN marketing_updated_at TIMESTAMP(3);

ALTER TABLE businesses
  ADD COLUMN cancellation_policy_id TEXT UNIQUE,
  ADD COLUMN cancellation_policy_free_cancel_hours INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN cancellation_policy_late_cancel_fee_percent INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN cancellation_policy_no_show_fee_percent INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN cancellation_policy_reschedule_allowed_hours INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN cancellation_policy_notes TEXT,
  ADD COLUMN cancellation_policy_updated_by TEXT,
  ADD COLUMN cancellation_policy_created_at TIMESTAMP(3),
  ADD COLUMN cancellation_policy_updated_at TIMESTAMP(3);

UPDATE customer_profiles t SET
  marketing_id = s.id,
  marketing_email = s.email_marketing,
  marketing_sms = s.sms_marketing,
  marketing_push = s.push_marketing,
  marketing_personalized_promotions = s.personalized_promotions,
  marketing_created_at = s.created_at,
  marketing_updated_at = s.updated_at
FROM marketing_preferences s WHERE t.id=s.customer_id;

DO $$ BEGIN
  IF (SELECT count(*) FROM marketing_preferences) <> (SELECT count(*) FROM customer_profiles WHERE marketing_id IS NOT NULL) THEN
    RAISE EXCEPTION 'marketing_preferences: migrated row count mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM marketing_preferences s JOIN customer_profiles t ON t.id=s.customer_id
    WHERE ROW(t.marketing_id, t.marketing_email, t.marketing_sms, t.marketing_push, t.marketing_personalized_promotions, t.marketing_created_at, t.marketing_updated_at)
      IS DISTINCT FROM ROW(s.id, s.email_marketing, s.sms_marketing, s.push_marketing, s.personalized_promotions, s.created_at, s.updated_at)) THEN
    RAISE EXCEPTION 'marketing_preferences: migrated values differ';
  END IF;
END $$;

UPDATE businesses t SET
  cancellation_policy_id = s.id,
  cancellation_policy_free_cancel_hours = s.free_cancel_hours,
  cancellation_policy_late_cancel_fee_percent = s.late_cancel_fee_percent,
  cancellation_policy_no_show_fee_percent = s.no_show_fee_percent,
  cancellation_policy_reschedule_allowed_hours = s.reschedule_allowed_hours,
  cancellation_policy_notes = s.notes,
  cancellation_policy_updated_by = s.updated_by,
  cancellation_policy_created_at = s.created_at,
  cancellation_policy_updated_at = s.updated_at
FROM cancellation_policies s WHERE t.id=s.business_id;

DO $$ BEGIN
  IF (SELECT count(*) FROM cancellation_policies) <> (SELECT count(*) FROM businesses WHERE cancellation_policy_id IS NOT NULL) THEN
    RAISE EXCEPTION 'cancellation_policies: migrated row count mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM cancellation_policies s JOIN businesses t ON t.id=s.business_id
    WHERE ROW(t.cancellation_policy_id, t.cancellation_policy_free_cancel_hours, t.cancellation_policy_late_cancel_fee_percent, t.cancellation_policy_no_show_fee_percent, t.cancellation_policy_reschedule_allowed_hours, t.cancellation_policy_notes, t.cancellation_policy_updated_by, t.cancellation_policy_created_at, t.cancellation_policy_updated_at)
      IS DISTINCT FROM ROW(s.id, s.free_cancel_hours, s.late_cancel_fee_percent, s.no_show_fee_percent, s.reschedule_allowed_hours, s.notes, s.updated_by, s.created_at, s.updated_at)) THEN
    RAISE EXCEPTION 'cancellation_policies: migrated values differ';
  END IF;
END $$;

-- All source columns, IDs, presence and component timestamps checked above.
DROP TABLE marketing_preferences;
DROP TABLE cancellation_policies;

ALTER TABLE "branches" ADD CONSTRAINT "branches_onboarding_presence_check" CHECK (("onboarding_id" IS NULL AND "onboarding_created_at" IS NULL AND "onboarding_updated_at" IS NULL AND "onboarding_current_step" IS NULL AND "onboarding_completed_steps" IS NULL) OR ("onboarding_id" IS NOT NULL AND "onboarding_created_at" IS NOT NULL AND "onboarding_updated_at" IS NOT NULL AND "onboarding_current_step" IS NOT NULL AND "onboarding_completed_steps" IS NOT NULL));

ALTER TABLE "branches" ADD CONSTRAINT "branches_bookingPolicy_presence_check" CHECK (("booking_policy_id" IS NULL AND "booking_policy_created_at" IS NULL AND "booking_policy_updated_at" IS NULL AND "booking_policy_lead_time_minutes" IS NULL AND "booking_policy_booking_horizon_days" IS NULL AND "booking_policy_cancellation_hours" IS NULL AND "booking_policy_reschedule_hours" IS NULL AND "booking_policy_early_check_in_minutes" IS NULL AND "booking_policy_grace_period_minutes" IS NULL AND "booking_policy_allow_walk_in" IS NULL AND "booking_policy_allow_counter_booking" IS NULL AND "booking_policy_default_buffer_minutes" IS NULL AND "booking_policy_overbooking_enabled" IS NULL AND "booking_policy_max_overbooked_slots" IS NULL) OR ("booking_policy_id" IS NOT NULL AND "booking_policy_created_at" IS NOT NULL AND "booking_policy_updated_at" IS NOT NULL AND "booking_policy_lead_time_minutes" IS NOT NULL AND "booking_policy_booking_horizon_days" IS NOT NULL AND "booking_policy_cancellation_hours" IS NOT NULL AND "booking_policy_reschedule_hours" IS NOT NULL AND "booking_policy_early_check_in_minutes" IS NOT NULL AND "booking_policy_grace_period_minutes" IS NOT NULL AND "booking_policy_allow_walk_in" IS NOT NULL AND "booking_policy_allow_counter_booking" IS NOT NULL AND "booking_policy_default_buffer_minutes" IS NOT NULL AND "booking_policy_overbooking_enabled" IS NOT NULL AND "booking_policy_max_overbooked_slots" IS NOT NULL));

ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_marketing_presence_check" CHECK (("marketing_id" IS NULL AND "marketing_created_at" IS NULL AND "marketing_updated_at" IS NULL) OR ("marketing_id" IS NOT NULL AND "marketing_created_at" IS NOT NULL AND "marketing_updated_at" IS NOT NULL));

ALTER TABLE "businesses" ADD CONSTRAINT "businesses_cancellationPolicy_presence_check" CHECK (("cancellation_policy_id" IS NULL AND "cancellation_policy_created_at" IS NULL AND "cancellation_policy_updated_at" IS NULL) OR ("cancellation_policy_id" IS NOT NULL AND "cancellation_policy_created_at" IS NOT NULL AND "cancellation_policy_updated_at" IS NOT NULL));

COMMIT;
