-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "RoleCode" AS ENUM ('CUSTOMER', 'BUSINESS_OWNER', 'RECEPTIONIST', 'PLATFORM_ADMIN');

-- CreateEnum
CREATE TYPE "TokenType" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "ResourceStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "HolidayMode" AS ENUM ('CLOSED', 'OVERRIDE');

-- CreateEnum
CREATE TYPE "ConfirmationMode" AS ENUM ('MANUAL', 'AUTO');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ChangeRequestType" AS ENUM ('RESCHEDULE', 'CANCEL');

-- CreateEnum
CREATE TYPE "ChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ViolationType" AS ENUM ('NO_SHOW', 'LATE_CANCELLATION');

-- CreateEnum
CREATE TYPE "RecurrenceFrequency" AS ENUM ('WEEKLY', 'BIWEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "RecurringStaffMode" AS ENUM ('SAME_STAFF', 'ANY_AVAILABLE');

-- CreateEnum
CREATE TYPE "RecurringPlanStatus" AS ENUM ('CREATING', 'ACTIVE', 'PAUSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MediaPurpose" AS ENUM ('PROMOTIONAL', 'RESULT', 'LEGAL_DOCUMENT', 'CONSENT_PROOF', 'AVATAR');

-- CreateEnum
CREATE TYPE "Visibility" AS ENUM ('PRIVATE', 'PUBLIC');

-- CreateEnum
CREATE TYPE "ImageType" AS ENUM ('PROMOTIONAL', 'RESULT');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'DELIVERED', 'FAILED');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('FIXED', 'PERCENT');

-- CreateEnum
CREATE TYPE "PromotionTargetMode" AS ENUM ('ALL', 'SELECTED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "password_hash" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_email_verified" BOOLEAN NOT NULL DEFAULT false,
    "is_phone_verified" BOOLEAN NOT NULL DEFAULT false,
    "date_of_birth" DATE,
    "address" TEXT,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "avatar_media_id" UUID,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_tokens" (
    "id" UUID NOT NULL,
    "type" "TokenType" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "account_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "rotation_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "code" "RoleCode" NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "business_id" UUID,
    "branch_id" UUID,
    "granted_by_id" UUID,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_profiles" (
    "id" UUID NOT NULL,
    "address" TEXT,
    "note" TEXT,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "customer_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_owner_profiles" (
    "id" UUID NOT NULL,
    "company_name" TEXT,
    "tax_code" TEXT,
    "identity_reference" TEXT,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "business_owner_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provinces" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "provinces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "districts" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "province_id" UUID NOT NULL,

    CONSTRAINT "districts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "businesses" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "contact_email" TEXT,
    "contact_phone" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "owner_id" UUID NOT NULL,
    "reviewed_by_id" UUID,
    "logo_media_id" UUID,

    CONSTRAINT "businesses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branches" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "business_id" UUID NOT NULL,
    "district_id" UUID,
    "reviewed_by_id" UUID,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_working_hours" (
    "id" UUID NOT NULL,
    "day_of_week" INTEGER NOT NULL,
    "open_minute" INTEGER,
    "close_minute" INTEGER,
    "is_off" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "branch_id" UUID NOT NULL,

    CONSTRAINT "branch_working_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_holidays" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "mode" "HolidayMode" NOT NULL,
    "open_minute" INTEGER,
    "close_minute" INTEGER,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "branch_id" UUID NOT NULL,

    CONSTRAINT "branch_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_booking_policies" (
    "id" UUID NOT NULL,
    "lead_time_minutes" INTEGER NOT NULL DEFAULT 60,
    "booking_horizon_days" INTEGER NOT NULL DEFAULT 90,
    "pending_hold_minutes" INTEGER NOT NULL DEFAULT 15,
    "cancellation_hours" INTEGER NOT NULL DEFAULT 2,
    "reschedule_hours" INTEGER NOT NULL DEFAULT 1,
    "early_check_in_minutes" INTEGER NOT NULL DEFAULT 30,
    "no_show_grace_minutes" INTEGER NOT NULL DEFAULT 15,
    "default_buffer_minutes" INTEGER NOT NULL DEFAULT 0,
    "confirmation_mode" "ConfirmationMode" NOT NULL DEFAULT 'MANUAL',
    "max_future_bookings" INTEGER NOT NULL DEFAULT 12,
    "max_pending_bookings" INTEGER NOT NULL DEFAULT 3,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "branch_id" UUID NOT NULL,

    CONSTRAINT "branch_booking_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_profiles" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "bio" TEXT,
    "is_bookable" BOOLEAN NOT NULL DEFAULT false,
    "public_visible" BOOLEAN NOT NULL DEFAULT true,
    "status" "ResourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "branch_id" UUID NOT NULL,

    CONSTRAINT "staff_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_working_hours" (
    "id" UUID NOT NULL,
    "day_of_week" INTEGER NOT NULL,
    "start_minute" INTEGER,
    "end_minute" INTEGER,
    "is_off" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "staff_id" UUID NOT NULL,

    CONSTRAINT "staff_working_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_time_offs" (
    "id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "staff_id" UUID NOT NULL,
    "recorded_by_id" UUID,

    CONSTRAINT "staff_time_offs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_services" (
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "staff_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,

    CONSTRAINT "staff_services_pkey" PRIMARY KEY ("staff_id","service_id")
);

-- CreateTable
CREATE TABLE "service_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "business_id" UUID NOT NULL,

    CONSTRAINT "service_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(14,2) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "status" "ResourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_bookable" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "branch_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_variants" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "service_id" UUID NOT NULL,

    CONSTRAINT "service_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "combos" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(14,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "branch_id" UUID NOT NULL,

    CONSTRAINT "combos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "combo_services" (
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "combo_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "variant_id" UUID,

    CONSTRAINT "combo_services_pkey" PRIMARY KEY ("combo_id","service_id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "booking_code" TEXT NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'PENDING',
    "pending_expires_at" TIMESTAMPTZ(3),
    "total_original_amount" DECIMAL(14,2) NOT NULL,
    "total_discount_amount" DECIMAL(14,2) NOT NULL,
    "total_estimated_amount" DECIMAL(14,2) NOT NULL,
    "occurrence_ordinal" INTEGER,
    "key_hash" TEXT,
    "request_fingerprint" TEXT,
    "result_version" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "customer_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "combo_id" UUID,
    "recurring_plan_id" UUID,
    "command_actor_id" UUID,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_services" (
    "id" UUID NOT NULL,
    "selection_order" INTEGER NOT NULL,
    "unit_ordinal" INTEGER NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "service_name_snapshot" TEXT NOT NULL,
    "variant_name_snapshot" TEXT,
    "combo_name_snapshot" TEXT,
    "category_name_snapshot" TEXT NOT NULL,
    "duration_snapshot" INTEGER NOT NULL,
    "price_original_snapshot" DECIMAL(14,2) NOT NULL,
    "discount_snapshot" DECIMAL(14,2) NOT NULL,
    "price_final_snapshot" DECIMAL(14,2) NOT NULL,
    "promotion_name_snapshot" TEXT,
    "promotion_type_snapshot" "DiscountType",
    "promotion_value_snapshot" DECIMAL(14,2),
    "blocks_capacity" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "booking_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "variant_id" UUID,
    "staff_id" UUID NOT NULL,
    "combo_id" UUID,
    "promotion_id" UUID,
    "category_snapshot_id" UUID NOT NULL,

    CONSTRAINT "booking_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_contacts" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "booking_id" UUID NOT NULL,

    CONSTRAINT "booking_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_status_histories" (
    "id" UUID NOT NULL,
    "from_status" "BookingStatus",
    "to_status" "BookingStatus" NOT NULL,
    "reason" TEXT,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "booking_id" UUID NOT NULL,
    "actor_id" UUID,

    CONSTRAINT "booking_status_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_change_requests" (
    "id" UUID NOT NULL,
    "request_type" "ChangeRequestType" NOT NULL,
    "proposed_start_at" TIMESTAMPTZ(3),
    "proposed_end_at" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "status" "ChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "key_hash" TEXT NOT NULL,
    "request_fingerprint" TEXT NOT NULL,
    "result_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "booking_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "reviewed_by_id" UUID,
    "proposed_staff_id" UUID,

    CONSTRAINT "appointment_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_violation_events" (
    "id" UUID NOT NULL,
    "type" "ViolationType" NOT NULL,
    "points" INTEGER NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "booking_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "recorded_by_id" UUID NOT NULL,
    "voided_by_id" UUID,
    "source_request_id" UUID,

    CONSTRAINT "booking_violation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_booking_policies" (
    "id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "customer_id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "trigger_event_id" UUID,

    CONSTRAINT "customer_booking_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_booking_plans" (
    "id" UUID NOT NULL,
    "frequency" "RecurrenceFrequency" NOT NULL,
    "staff_mode" "RecurringStaffMode" NOT NULL,
    "anchor_date" DATE NOT NULL,
    "preferred_minute" INTEGER NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "occurrence_count" INTEGER NOT NULL,
    "status" "RecurringPlanStatus" NOT NULL DEFAULT 'CREATING',
    "policy_version" INTEGER NOT NULL DEFAULT 1,
    "key_hash" TEXT NOT NULL,
    "request_fingerprint" TEXT NOT NULL,
    "result_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "customer_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "staff_id" UUID,
    "combo_id" UUID,
    "command_actor_id" UUID NOT NULL,

    CONSTRAINT "recurring_booking_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_files" (
    "id" UUID NOT NULL,
    "purpose" "MediaPurpose" NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "business_id" UUID,
    "branch_id" UUID,
    "uploader_id" UUID NOT NULL,

    CONSTRAINT "media_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_images" (
    "id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "business_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,

    CONSTRAINT "business_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_images" (
    "id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "branch_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,

    CONSTRAINT "branch_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_images" (
    "id" UUID NOT NULL,
    "image_type" "ImageType" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
    "consent_subject_reference" TEXT,
    "consent_captured_at" TIMESTAMPTZ(3),
    "consent_source" TEXT,
    "consent_version" TEXT,
    "revoked_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "service_id" UUID NOT NULL,
    "booking_id" UUID,
    "booking_service_id" UUID,
    "consent_subject_id" UUID,
    "consent_captured_by_id" UUID,
    "published_by_id" UUID,
    "proof_media_id" UUID,
    "media_id" UUID NOT NULL,

    CONSTRAINT "service_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "combo_images" (
    "id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "combo_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,

    CONSTRAINT "combo_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_images" (
    "id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "staff_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,

    CONSTRAINT "staff_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "visibility" "Visibility" NOT NULL DEFAULT 'PUBLIC',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "booking_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_service_ratings" (
    "id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "review_id" UUID NOT NULL,
    "booking_service_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,

    CONSTRAINT "review_service_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "user_id" UUID NOT NULL,
    "booking_id" UUID,
    "change_request_id" UUID,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_outboxs" (
    "id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "aggregate_id" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "available_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "user_id" UUID NOT NULL,
    "notification_id" UUID,
    "booking_id" UUID,
    "change_request_id" UUID,

    CONSTRAINT "notification_outboxs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "actor_id" UUID,
    "business_id" UUID,
    "branch_id" UUID,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_saved_services" (
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "customer_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,

    CONSTRAINT "customer_saved_services_pkey" PRIMARY KEY ("customer_id","service_id")
);

-- CreateTable
CREATE TABLE "business_documents" (
    "id" UUID NOT NULL,
    "document_type" TEXT NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "business_id" UUID NOT NULL,
    "reviewed_by_id" UUID,
    "media_id" UUID NOT NULL,

    CONSTRAINT "business_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_documents" (
    "id" UUID NOT NULL,
    "document_type" TEXT NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "branch_id" UUID NOT NULL,
    "reviewed_by_id" UUID,
    "media_id" UUID NOT NULL,

    CONSTRAINT "branch_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "DiscountType" NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "auto_apply" BOOLEAN NOT NULL DEFAULT true,
    "target_mode" "PromotionTargetMode" NOT NULL DEFAULT 'SELECTED',
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_services" (
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "promotion_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,

    CONSTRAINT "promotion_services_pkey" PRIMARY KEY ("promotion_id","service_id")
);

-- CreateTable
CREATE TABLE "promotion_combos" (
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "promotion_id" UUID NOT NULL,
    "combo_id" UUID NOT NULL,

    CONSTRAINT "promotion_combos_pkey" PRIMARY KEY ("promotion_id","combo_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_avatar_media_id_idx" ON "users"("avatar_media_id");

-- CreateIndex
CREATE UNIQUE INDEX "account_tokens_token_hash_key" ON "account_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "account_tokens_user_id_type_idx" ON "account_tokens"("user_id", "type");

-- CreateIndex
CREATE INDEX "account_tokens_expires_at_idx" ON "account_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "account_tokens_user_id_idx" ON "account_tokens"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_refresh_token_hash_key" ON "user_sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_revoked_at_idx" ON "user_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "user_sessions_expires_at_idx" ON "user_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_idx" ON "user_sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE INDEX "user_roles_user_id_expires_at_idx" ON "user_roles"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "user_roles_business_id_branch_id_role_id_idx" ON "user_roles"("business_id", "branch_id", "role_id");

-- CreateIndex
CREATE INDEX "user_roles_user_id_idx" ON "user_roles"("user_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE INDEX "user_roles_business_id_idx" ON "user_roles"("business_id");

-- CreateIndex
CREATE INDEX "user_roles_branch_id_idx" ON "user_roles"("branch_id");

-- CreateIndex
CREATE INDEX "user_roles_granted_by_id_idx" ON "user_roles"("granted_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_profiles_user_id_key" ON "customer_profiles"("user_id");

-- CreateIndex
CREATE INDEX "customer_profiles_user_id_idx" ON "customer_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_owner_profiles_user_id_key" ON "business_owner_profiles"("user_id");

-- CreateIndex
CREATE INDEX "business_owner_profiles_user_id_idx" ON "business_owner_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "provinces_code_key" ON "provinces"("code");

-- CreateIndex
CREATE INDEX "districts_province_id_idx" ON "districts"("province_id");

-- CreateIndex
CREATE UNIQUE INDEX "districts_province_id_code_key" ON "districts"("province_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "businesses_slug_key" ON "businesses"("slug");

-- CreateIndex
CREATE INDEX "businesses_owner_id_status_idx" ON "businesses"("owner_id", "status");

-- CreateIndex
CREATE INDEX "businesses_status_idx" ON "businesses"("status");

-- CreateIndex
CREATE INDEX "businesses_owner_id_idx" ON "businesses"("owner_id");

-- CreateIndex
CREATE INDEX "businesses_reviewed_by_id_idx" ON "businesses"("reviewed_by_id");

-- CreateIndex
CREATE INDEX "businesses_logo_media_id_idx" ON "businesses"("logo_media_id");

-- CreateIndex
CREATE INDEX "branches_business_id_status_deleted_at_idx" ON "branches"("business_id", "status", "deleted_at");

-- CreateIndex
CREATE INDEX "branches_district_id_status_idx" ON "branches"("district_id", "status");

-- CreateIndex
CREATE INDEX "branches_business_id_idx" ON "branches"("business_id");

-- CreateIndex
CREATE INDEX "branches_district_id_idx" ON "branches"("district_id");

-- CreateIndex
CREATE INDEX "branches_reviewed_by_id_idx" ON "branches"("reviewed_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "branches_id_business_id_key" ON "branches"("id", "business_id");

-- CreateIndex
CREATE INDEX "branch_working_hours_branch_id_idx" ON "branch_working_hours"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "branch_working_hours_branch_id_day_of_week_key" ON "branch_working_hours"("branch_id", "day_of_week");

-- CreateIndex
CREATE INDEX "branch_holidays_branch_id_idx" ON "branch_holidays"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "branch_holidays_branch_id_date_key" ON "branch_holidays"("branch_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "branch_booking_policies_branch_id_key" ON "branch_booking_policies"("branch_id");

-- CreateIndex
CREATE INDEX "branch_booking_policies_branch_id_idx" ON "branch_booking_policies"("branch_id");

-- CreateIndex
CREATE INDEX "staff_profiles_branch_id_status_is_bookable_public_visible_idx" ON "staff_profiles"("branch_id", "status", "is_bookable", "public_visible");

-- CreateIndex
CREATE INDEX "staff_profiles_branch_id_idx" ON "staff_profiles"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_id_branch_id_key" ON "staff_profiles"("id", "branch_id");

-- CreateIndex
CREATE INDEX "staff_working_hours_staff_id_day_of_week_idx" ON "staff_working_hours"("staff_id", "day_of_week");

-- CreateIndex
CREATE INDEX "staff_working_hours_staff_id_idx" ON "staff_working_hours"("staff_id");

-- CreateIndex
CREATE INDEX "staff_time_offs_staff_id_starts_at_ends_at_idx" ON "staff_time_offs"("staff_id", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "staff_time_offs_staff_id_idx" ON "staff_time_offs"("staff_id");

-- CreateIndex
CREATE INDEX "staff_time_offs_recorded_by_id_idx" ON "staff_time_offs"("recorded_by_id");

-- CreateIndex
CREATE INDEX "staff_services_staff_id_idx" ON "staff_services"("staff_id");

-- CreateIndex
CREATE INDEX "staff_services_service_id_idx" ON "staff_services"("service_id");

-- CreateIndex
CREATE INDEX "service_categories_business_id_deleted_at_idx" ON "service_categories"("business_id", "deleted_at");

-- CreateIndex
CREATE INDEX "service_categories_business_id_idx" ON "service_categories"("business_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_categories_business_id_slug_key" ON "service_categories"("business_id", "slug");

-- CreateIndex
CREATE INDEX "services_branch_id_status_deleted_at_idx" ON "services"("branch_id", "status", "deleted_at");

-- CreateIndex
CREATE INDEX "services_price_idx" ON "services"("price");

-- CreateIndex
CREATE INDEX "services_branch_id_idx" ON "services"("branch_id");

-- CreateIndex
CREATE INDEX "services_category_id_idx" ON "services"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "services_id_branch_id_key" ON "services"("id", "branch_id");

-- CreateIndex
CREATE INDEX "service_variants_service_id_idx" ON "service_variants"("service_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_variants_service_id_code_key" ON "service_variants"("service_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "service_variants_id_service_id_key" ON "service_variants"("id", "service_id");

-- CreateIndex
CREATE INDEX "combos_branch_id_active_idx" ON "combos"("branch_id", "active");

-- CreateIndex
CREATE INDEX "combos_branch_id_idx" ON "combos"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "combos_id_branch_id_key" ON "combos"("id", "branch_id");

-- CreateIndex
CREATE INDEX "combo_services_combo_id_idx" ON "combo_services"("combo_id");

-- CreateIndex
CREATE INDEX "combo_services_service_id_idx" ON "combo_services"("service_id");

-- CreateIndex
CREATE INDEX "combo_services_variant_id_idx" ON "combo_services"("variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "combo_services_combo_id_sort_order_key" ON "combo_services"("combo_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_booking_code_key" ON "bookings"("booking_code");

-- CreateIndex
CREATE INDEX "bookings_branch_id_start_at_status_idx" ON "bookings"("branch_id", "start_at", "status");

-- CreateIndex
CREATE INDEX "bookings_customer_id_start_at_status_idx" ON "bookings"("customer_id", "start_at", "status");

-- CreateIndex
CREATE INDEX "bookings_status_pending_expires_at_idx" ON "bookings"("status", "pending_expires_at");

-- CreateIndex
CREATE INDEX "bookings_customer_id_idx" ON "bookings"("customer_id");

-- CreateIndex
CREATE INDEX "bookings_branch_id_idx" ON "bookings"("branch_id");

-- CreateIndex
CREATE INDEX "bookings_combo_id_idx" ON "bookings"("combo_id");

-- CreateIndex
CREATE INDEX "bookings_recurring_plan_id_idx" ON "bookings"("recurring_plan_id");

-- CreateIndex
CREATE INDEX "bookings_command_actor_id_idx" ON "bookings"("command_actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_recurring_plan_id_occurrence_ordinal_key" ON "bookings"("recurring_plan_id", "occurrence_ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_command_actor_id_key_hash_key" ON "bookings"("command_actor_id", "key_hash");

-- CreateIndex
CREATE INDEX "booking_services_staff_id_start_at_end_at_idx" ON "booking_services"("staff_id", "start_at", "end_at");

-- CreateIndex
CREATE INDEX "booking_services_booking_id_idx" ON "booking_services"("booking_id");

-- CreateIndex
CREATE INDEX "booking_services_service_id_idx" ON "booking_services"("service_id");

-- CreateIndex
CREATE INDEX "booking_services_variant_id_idx" ON "booking_services"("variant_id");

-- CreateIndex
CREATE INDEX "booking_services_staff_id_idx" ON "booking_services"("staff_id");

-- CreateIndex
CREATE INDEX "booking_services_combo_id_idx" ON "booking_services"("combo_id");

-- CreateIndex
CREATE INDEX "booking_services_promotion_id_idx" ON "booking_services"("promotion_id");

-- CreateIndex
CREATE INDEX "booking_services_category_snapshot_id_idx" ON "booking_services"("category_snapshot_id");

-- CreateIndex
CREATE UNIQUE INDEX "booking_services_booking_id_selection_order_unit_ordinal_key" ON "booking_services"("booking_id", "selection_order", "unit_ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "booking_contacts_booking_id_key" ON "booking_contacts"("booking_id");

-- CreateIndex
CREATE INDEX "booking_contacts_booking_id_idx" ON "booking_contacts"("booking_id");

-- CreateIndex
CREATE INDEX "booking_status_histories_booking_id_occurred_at_idx" ON "booking_status_histories"("booking_id", "occurred_at");

-- CreateIndex
CREATE INDEX "booking_status_histories_booking_id_idx" ON "booking_status_histories"("booking_id");

-- CreateIndex
CREATE INDEX "booking_status_histories_actor_id_idx" ON "booking_status_histories"("actor_id");

-- CreateIndex
CREATE INDEX "appointment_change_requests_booking_id_status_idx" ON "appointment_change_requests"("booking_id", "status");

-- CreateIndex
CREATE INDEX "appointment_change_requests_status_expires_at_idx" ON "appointment_change_requests"("status", "expires_at");

-- CreateIndex
CREATE INDEX "appointment_change_requests_booking_id_idx" ON "appointment_change_requests"("booking_id");

-- CreateIndex
CREATE INDEX "appointment_change_requests_requested_by_id_idx" ON "appointment_change_requests"("requested_by_id");

-- CreateIndex
CREATE INDEX "appointment_change_requests_reviewed_by_id_idx" ON "appointment_change_requests"("reviewed_by_id");

-- CreateIndex
CREATE INDEX "appointment_change_requests_proposed_staff_id_idx" ON "appointment_change_requests"("proposed_staff_id");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_change_requests_requested_by_id_key_hash_key" ON "appointment_change_requests"("requested_by_id", "key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "booking_violation_events_source_request_id_key" ON "booking_violation_events"("source_request_id");

-- CreateIndex
CREATE INDEX "booking_violation_events_customer_id_business_id_occurred_a_idx" ON "booking_violation_events"("customer_id", "business_id", "occurred_at");

-- CreateIndex
CREATE INDEX "booking_violation_events_booking_id_idx" ON "booking_violation_events"("booking_id");

-- CreateIndex
CREATE INDEX "booking_violation_events_customer_id_idx" ON "booking_violation_events"("customer_id");

-- CreateIndex
CREATE INDEX "booking_violation_events_business_id_idx" ON "booking_violation_events"("business_id");

-- CreateIndex
CREATE INDEX "booking_violation_events_recorded_by_id_idx" ON "booking_violation_events"("recorded_by_id");

-- CreateIndex
CREATE INDEX "booking_violation_events_voided_by_id_idx" ON "booking_violation_events"("voided_by_id");

-- CreateIndex
CREATE INDEX "booking_violation_events_source_request_id_idx" ON "booking_violation_events"("source_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_booking_policies_trigger_event_id_key" ON "customer_booking_policies"("trigger_event_id");

-- CreateIndex
CREATE INDEX "customer_booking_policies_business_id_ends_at_idx" ON "customer_booking_policies"("business_id", "ends_at");

-- CreateIndex
CREATE INDEX "customer_booking_policies_customer_id_idx" ON "customer_booking_policies"("customer_id");

-- CreateIndex
CREATE INDEX "customer_booking_policies_business_id_idx" ON "customer_booking_policies"("business_id");

-- CreateIndex
CREATE INDEX "customer_booking_policies_trigger_event_id_idx" ON "customer_booking_policies"("trigger_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_booking_policies_customer_id_business_id_key" ON "customer_booking_policies"("customer_id", "business_id");

-- CreateIndex
CREATE INDEX "recurring_booking_plans_customer_id_status_idx" ON "recurring_booking_plans"("customer_id", "status");

-- CreateIndex
CREATE INDEX "recurring_booking_plans_branch_id_status_idx" ON "recurring_booking_plans"("branch_id", "status");

-- CreateIndex
CREATE INDEX "recurring_booking_plans_customer_id_idx" ON "recurring_booking_plans"("customer_id");

-- CreateIndex
CREATE INDEX "recurring_booking_plans_branch_id_idx" ON "recurring_booking_plans"("branch_id");

-- CreateIndex
CREATE INDEX "recurring_booking_plans_staff_id_idx" ON "recurring_booking_plans"("staff_id");

-- CreateIndex
CREATE INDEX "recurring_booking_plans_combo_id_idx" ON "recurring_booking_plans"("combo_id");

-- CreateIndex
CREATE INDEX "recurring_booking_plans_command_actor_id_idx" ON "recurring_booking_plans"("command_actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_booking_plans_id_customer_id_branch_id_key" ON "recurring_booking_plans"("id", "customer_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_booking_plans_command_actor_id_key_hash_key" ON "recurring_booking_plans"("command_actor_id", "key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "media_files_storage_key_key" ON "media_files"("storage_key");

-- CreateIndex
CREATE INDEX "media_files_business_id_branch_id_purpose_idx" ON "media_files"("business_id", "branch_id", "purpose");

-- CreateIndex
CREATE INDEX "media_files_business_id_idx" ON "media_files"("business_id");

-- CreateIndex
CREATE INDEX "media_files_branch_id_idx" ON "media_files"("branch_id");

-- CreateIndex
CREATE INDEX "media_files_uploader_id_idx" ON "media_files"("uploader_id");

-- CreateIndex
CREATE INDEX "business_images_business_id_sort_order_idx" ON "business_images"("business_id", "sort_order");

-- CreateIndex
CREATE INDEX "business_images_business_id_idx" ON "business_images"("business_id");

-- CreateIndex
CREATE INDEX "business_images_media_id_idx" ON "business_images"("media_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_images_business_id_media_id_key" ON "business_images"("business_id", "media_id");

-- CreateIndex
CREATE INDEX "branch_images_branch_id_sort_order_idx" ON "branch_images"("branch_id", "sort_order");

-- CreateIndex
CREATE INDEX "branch_images_branch_id_idx" ON "branch_images"("branch_id");

-- CreateIndex
CREATE INDEX "branch_images_media_id_idx" ON "branch_images"("media_id");

-- CreateIndex
CREATE UNIQUE INDEX "branch_images_branch_id_media_id_key" ON "branch_images"("branch_id", "media_id");

-- CreateIndex
CREATE INDEX "service_images_service_id_image_type_visibility_idx" ON "service_images"("service_id", "image_type", "visibility");

-- CreateIndex
CREATE INDEX "service_images_service_id_idx" ON "service_images"("service_id");

-- CreateIndex
CREATE INDEX "service_images_booking_id_idx" ON "service_images"("booking_id");

-- CreateIndex
CREATE INDEX "service_images_booking_service_id_idx" ON "service_images"("booking_service_id");

-- CreateIndex
CREATE INDEX "service_images_consent_subject_id_idx" ON "service_images"("consent_subject_id");

-- CreateIndex
CREATE INDEX "service_images_consent_captured_by_id_idx" ON "service_images"("consent_captured_by_id");

-- CreateIndex
CREATE INDEX "service_images_published_by_id_idx" ON "service_images"("published_by_id");

-- CreateIndex
CREATE INDEX "service_images_proof_media_id_idx" ON "service_images"("proof_media_id");

-- CreateIndex
CREATE INDEX "service_images_media_id_idx" ON "service_images"("media_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_images_service_id_media_id_key" ON "service_images"("service_id", "media_id");

-- CreateIndex
CREATE INDEX "combo_images_combo_id_sort_order_idx" ON "combo_images"("combo_id", "sort_order");

-- CreateIndex
CREATE INDEX "combo_images_combo_id_idx" ON "combo_images"("combo_id");

-- CreateIndex
CREATE INDEX "combo_images_media_id_idx" ON "combo_images"("media_id");

-- CreateIndex
CREATE UNIQUE INDEX "combo_images_combo_id_media_id_key" ON "combo_images"("combo_id", "media_id");

-- CreateIndex
CREATE INDEX "staff_images_staff_id_sort_order_idx" ON "staff_images"("staff_id", "sort_order");

-- CreateIndex
CREATE INDEX "staff_images_staff_id_idx" ON "staff_images"("staff_id");

-- CreateIndex
CREATE INDEX "staff_images_media_id_idx" ON "staff_images"("media_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_images_staff_id_media_id_key" ON "staff_images"("staff_id", "media_id");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_booking_id_key" ON "reviews"("booking_id");

-- CreateIndex
CREATE INDEX "reviews_booking_id_idx" ON "reviews"("booking_id");

-- CreateIndex
CREATE INDEX "reviews_customer_id_idx" ON "reviews"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "review_service_ratings_booking_service_id_key" ON "review_service_ratings"("booking_service_id");

-- CreateIndex
CREATE INDEX "review_service_ratings_staff_id_rating_idx" ON "review_service_ratings"("staff_id", "rating");

-- CreateIndex
CREATE INDEX "review_service_ratings_review_id_idx" ON "review_service_ratings"("review_id");

-- CreateIndex
CREATE INDEX "review_service_ratings_booking_service_id_idx" ON "review_service_ratings"("booking_service_id");

-- CreateIndex
CREATE INDEX "review_service_ratings_staff_id_idx" ON "review_service_ratings"("staff_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupe_key_key" ON "notifications"("dedupe_key");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_idx" ON "notifications"("user_id");

-- CreateIndex
CREATE INDEX "notifications_booking_id_idx" ON "notifications"("booking_id");

-- CreateIndex
CREATE INDEX "notifications_change_request_id_idx" ON "notifications"("change_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_outboxs_dedupe_key_key" ON "notification_outboxs"("dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "notification_outboxs_notification_id_key" ON "notification_outboxs"("notification_id");

-- CreateIndex
CREATE INDEX "notification_outboxs_status_available_at_idx" ON "notification_outboxs"("status", "available_at");

-- CreateIndex
CREATE INDEX "notification_outboxs_user_id_created_at_idx" ON "notification_outboxs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "notification_outboxs_user_id_idx" ON "notification_outboxs"("user_id");

-- CreateIndex
CREATE INDEX "notification_outboxs_notification_id_idx" ON "notification_outboxs"("notification_id");

-- CreateIndex
CREATE INDEX "notification_outboxs_booking_id_idx" ON "notification_outboxs"("booking_id");

-- CreateIndex
CREATE INDEX "notification_outboxs_change_request_id_idx" ON "notification_outboxs"("change_request_id");

-- CreateIndex
CREATE INDEX "audit_logs_business_id_occurred_at_idx" ON "audit_logs"("business_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_occurred_at_idx" ON "audit_logs"("entity_type", "entity_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");

-- CreateIndex
CREATE INDEX "audit_logs_business_id_idx" ON "audit_logs"("business_id");

-- CreateIndex
CREATE INDEX "audit_logs_branch_id_idx" ON "audit_logs"("branch_id");

-- CreateIndex
CREATE INDEX "customer_saved_services_customer_id_created_at_idx" ON "customer_saved_services"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "customer_saved_services_customer_id_idx" ON "customer_saved_services"("customer_id");

-- CreateIndex
CREATE INDEX "customer_saved_services_service_id_idx" ON "customer_saved_services"("service_id");

-- CreateIndex
CREATE INDEX "business_documents_business_id_status_idx" ON "business_documents"("business_id", "status");

-- CreateIndex
CREATE INDEX "business_documents_business_id_idx" ON "business_documents"("business_id");

-- CreateIndex
CREATE INDEX "business_documents_reviewed_by_id_idx" ON "business_documents"("reviewed_by_id");

-- CreateIndex
CREATE INDEX "business_documents_media_id_idx" ON "business_documents"("media_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_documents_business_id_document_type_key" ON "business_documents"("business_id", "document_type");

-- CreateIndex
CREATE INDEX "branch_documents_branch_id_status_idx" ON "branch_documents"("branch_id", "status");

-- CreateIndex
CREATE INDEX "branch_documents_branch_id_idx" ON "branch_documents"("branch_id");

-- CreateIndex
CREATE INDEX "branch_documents_reviewed_by_id_idx" ON "branch_documents"("reviewed_by_id");

-- CreateIndex
CREATE INDEX "branch_documents_media_id_idx" ON "branch_documents"("media_id");

-- CreateIndex
CREATE UNIQUE INDEX "branch_documents_branch_id_document_type_key" ON "branch_documents"("branch_id", "document_type");

-- CreateIndex
CREATE INDEX "promotions_business_id_branch_id_active_starts_at_ends_at_idx" ON "promotions"("business_id", "branch_id", "active", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "promotions_business_id_idx" ON "promotions"("business_id");

-- CreateIndex
CREATE INDEX "promotions_branch_id_idx" ON "promotions"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "promotions_id_business_id_key" ON "promotions"("id", "business_id");

-- CreateIndex
CREATE INDEX "promotion_services_promotion_id_idx" ON "promotion_services"("promotion_id");

-- CreateIndex
CREATE INDEX "promotion_services_service_id_idx" ON "promotion_services"("service_id");

-- CreateIndex
CREATE INDEX "promotion_combos_promotion_id_idx" ON "promotion_combos"("promotion_id");

-- CreateIndex
CREATE INDEX "promotion_combos_combo_id_idx" ON "promotion_combos"("combo_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_avatar_media_id_fkey" FOREIGN KEY ("avatar_media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "account_tokens" ADD CONSTRAINT "account_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_granted_by_id_fkey" FOREIGN KEY ("granted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "business_owner_profiles" ADD CONSTRAINT "business_owner_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "districts" ADD CONSTRAINT "districts_province_id_fkey" FOREIGN KEY ("province_id") REFERENCES "provinces"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "business_owner_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_logo_media_id_fkey" FOREIGN KEY ("logo_media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branch_working_hours" ADD CONSTRAINT "branch_working_hours_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branch_holidays" ADD CONSTRAINT "branch_holidays_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branch_booking_policies" ADD CONSTRAINT "branch_booking_policies_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_working_hours" ADD CONSTRAINT "staff_working_hours_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_time_offs" ADD CONSTRAINT "staff_time_offs_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_time_offs" ADD CONSTRAINT "staff_time_offs_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_categories" ADD CONSTRAINT "service_categories_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_variants" ADD CONSTRAINT "service_variants_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "combos" ADD CONSTRAINT "combos_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "combo_services" ADD CONSTRAINT "combo_services_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "combos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "combo_services" ADD CONSTRAINT "combo_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "combo_services" ADD CONSTRAINT "combo_services_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "service_variants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "combos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_recurring_plan_id_fkey" FOREIGN KEY ("recurring_plan_id") REFERENCES "recurring_booking_plans"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_command_actor_id_fkey" FOREIGN KEY ("command_actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_services" ADD CONSTRAINT "booking_services_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_services" ADD CONSTRAINT "booking_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_services" ADD CONSTRAINT "booking_services_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "service_variants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_services" ADD CONSTRAINT "booking_services_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_services" ADD CONSTRAINT "booking_services_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "combos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_services" ADD CONSTRAINT "booking_services_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_services" ADD CONSTRAINT "booking_services_category_snapshot_id_fkey" FOREIGN KEY ("category_snapshot_id") REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_contacts" ADD CONSTRAINT "booking_contacts_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_status_histories" ADD CONSTRAINT "booking_status_histories_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_status_histories" ADD CONSTRAINT "booking_status_histories_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "appointment_change_requests" ADD CONSTRAINT "appointment_change_requests_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "appointment_change_requests" ADD CONSTRAINT "appointment_change_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "appointment_change_requests" ADD CONSTRAINT "appointment_change_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "appointment_change_requests" ADD CONSTRAINT "appointment_change_requests_proposed_staff_id_fkey" FOREIGN KEY ("proposed_staff_id") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_violation_events" ADD CONSTRAINT "booking_violation_events_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_violation_events" ADD CONSTRAINT "booking_violation_events_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_violation_events" ADD CONSTRAINT "booking_violation_events_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_violation_events" ADD CONSTRAINT "booking_violation_events_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_violation_events" ADD CONSTRAINT "booking_violation_events_voided_by_id_fkey" FOREIGN KEY ("voided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "booking_violation_events" ADD CONSTRAINT "booking_violation_events_source_request_id_fkey" FOREIGN KEY ("source_request_id") REFERENCES "appointment_change_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customer_booking_policies" ADD CONSTRAINT "customer_booking_policies_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customer_booking_policies" ADD CONSTRAINT "customer_booking_policies_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customer_booking_policies" ADD CONSTRAINT "customer_booking_policies_trigger_event_id_fkey" FOREIGN KEY ("trigger_event_id") REFERENCES "booking_violation_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "recurring_booking_plans" ADD CONSTRAINT "recurring_booking_plans_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "recurring_booking_plans" ADD CONSTRAINT "recurring_booking_plans_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "recurring_booking_plans" ADD CONSTRAINT "recurring_booking_plans_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "recurring_booking_plans" ADD CONSTRAINT "recurring_booking_plans_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "combos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "recurring_booking_plans" ADD CONSTRAINT "recurring_booking_plans_command_actor_id_fkey" FOREIGN KEY ("command_actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "media_files" ADD CONSTRAINT "media_files_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "media_files" ADD CONSTRAINT "media_files_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "media_files" ADD CONSTRAINT "media_files_uploader_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "business_images" ADD CONSTRAINT "business_images_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "business_images" ADD CONSTRAINT "business_images_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branch_images" ADD CONSTRAINT "branch_images_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branch_images" ADD CONSTRAINT "branch_images_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_images" ADD CONSTRAINT "service_images_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_images" ADD CONSTRAINT "service_images_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_images" ADD CONSTRAINT "service_images_booking_service_id_fkey" FOREIGN KEY ("booking_service_id") REFERENCES "booking_services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_images" ADD CONSTRAINT "service_images_consent_subject_id_fkey" FOREIGN KEY ("consent_subject_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_images" ADD CONSTRAINT "service_images_consent_captured_by_id_fkey" FOREIGN KEY ("consent_captured_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_images" ADD CONSTRAINT "service_images_published_by_id_fkey" FOREIGN KEY ("published_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_images" ADD CONSTRAINT "service_images_proof_media_id_fkey" FOREIGN KEY ("proof_media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_images" ADD CONSTRAINT "service_images_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "combo_images" ADD CONSTRAINT "combo_images_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "combos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "combo_images" ADD CONSTRAINT "combo_images_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_images" ADD CONSTRAINT "staff_images_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "staff_images" ADD CONSTRAINT "staff_images_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "review_service_ratings" ADD CONSTRAINT "review_service_ratings_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "review_service_ratings" ADD CONSTRAINT "review_service_ratings_booking_service_id_fkey" FOREIGN KEY ("booking_service_id") REFERENCES "booking_services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "review_service_ratings" ADD CONSTRAINT "review_service_ratings_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_change_request_id_fkey" FOREIGN KEY ("change_request_id") REFERENCES "appointment_change_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification_outboxs" ADD CONSTRAINT "notification_outboxs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification_outboxs" ADD CONSTRAINT "notification_outboxs_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification_outboxs" ADD CONSTRAINT "notification_outboxs_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification_outboxs" ADD CONSTRAINT "notification_outboxs_change_request_id_fkey" FOREIGN KEY ("change_request_id") REFERENCES "appointment_change_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customer_saved_services" ADD CONSTRAINT "customer_saved_services_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customer_saved_services" ADD CONSTRAINT "customer_saved_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "business_documents" ADD CONSTRAINT "business_documents_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "business_documents" ADD CONSTRAINT "business_documents_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "business_documents" ADD CONSTRAINT "business_documents_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branch_documents" ADD CONSTRAINT "branch_documents_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branch_documents" ADD CONSTRAINT "branch_documents_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "branch_documents" ADD CONSTRAINT "branch_documents_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "promotion_services" ADD CONSTRAINT "promotion_services_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "promotion_services" ADD CONSTRAINT "promotion_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "promotion_combos" ADD CONSTRAINT "promotion_combos_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "promotion_combos" ADD CONSTRAINT "promotion_combos_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "combos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
