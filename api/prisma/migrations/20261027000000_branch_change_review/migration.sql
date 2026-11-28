-- Prepared only. This additive migration must be explicitly approved before
-- execution. It does not backfill or change any existing booking/branch row.
CREATE TYPE "BranchChangeStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

ALTER TABLE "bookings" ADD COLUMN "branch_location_snapshot" JSONB;
ALTER TABLE "bookings" ADD CONSTRAINT "booking_location_snapshot_shape" CHECK (
  "branch_location_snapshot" IS NULL OR COALESCE(
    jsonb_typeof("branch_location_snapshot") = 'object'
    AND jsonb_typeof("branch_location_snapshot"->'address') = 'string'
    AND length(btrim("branch_location_snapshot"->>'address')) > 0
    AND jsonb_typeof("branch_location_snapshot"->'wardId') IN ('string', 'null')
    AND jsonb_typeof("branch_location_snapshot"->'districtId') IN ('string', 'null'),
    false
  )
);

-- Existing mvp48_booking_guard compares to_jsonb(NEW/OLD) after excluding only
-- its established mutable fields. Therefore this new snapshot is already
-- immutable on UPDATE, including SQL NULL -> snapshot. INSERT and lifecycle
-- updates retaining the same snapshot remain valid. Any future legacy backfill
-- needs a separately approved controlled plan for that guard; do not weaken it
-- here and do not UPDATE existing booking rows in this migration.

CREATE TABLE "branch_change_requests" (
  "id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "media_id" UUID NOT NULL,
  "previous_media_id" UUID,
  "requested_by_id" UUID NOT NULL,
  "reviewed_by_id" UUID,
  "status" "BranchChangeStatus" NOT NULL DEFAULT 'PENDING',
  "version" INTEGER NOT NULL DEFAULT 0,
  "base_snapshot" JSONB NOT NULL,
  "proposed_snapshot" JSONB NOT NULL,
  "reason" TEXT,
  "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewed_at" TIMESTAMPTZ(3),
  "review_note" TEXT,
  "applied_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "branch_change_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "branch_change_requests_version_check" CHECK ("version" >= 0),
  CONSTRAINT "branch_change_requests_base_object_check" CHECK (jsonb_typeof("base_snapshot") = 'object'),
  CONSTRAINT "branch_change_requests_proposed_object_check" CHECK (jsonb_typeof("proposed_snapshot") = 'object'),
  CONSTRAINT "branch_change_requests_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "branch_change_requests_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "branch_change_requests_previous_media_id_fkey" FOREIGN KEY ("previous_media_id") REFERENCES "media_files"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "branch_change_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "branch_change_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "branch_change_requests_one_pending_per_branch"
  ON "branch_change_requests"("branch_id") WHERE "status" = 'PENDING';
CREATE INDEX "branch_change_requests_branch_id_status_submitted_at_idx" ON "branch_change_requests"("branch_id", "status", "submitted_at");
CREATE INDEX "branch_change_requests_status_submitted_at_id_idx" ON "branch_change_requests"("status", "submitted_at", "id");
CREATE INDEX "branch_change_requests_media_id_idx" ON "branch_change_requests"("media_id");
CREATE INDEX "branch_change_requests_previous_media_id_idx" ON "branch_change_requests"("previous_media_id");
CREATE INDEX "branch_change_requests_requested_by_id_idx" ON "branch_change_requests"("requested_by_id");
CREATE INDEX "branch_change_requests_reviewed_by_id_idx" ON "branch_change_requests"("reviewed_by_id");
