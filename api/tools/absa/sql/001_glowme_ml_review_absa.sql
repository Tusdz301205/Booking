-- GlowMe ML sidecar store for PhoBERT E1 review analysis (queue + results).
-- Additive and idempotent: creates schema glowme_ml and one table; never alters or drops public tables.
-- It lives OUTSIDE prisma/schema.prisma on purpose: the Prisma schema is under SCR-controlled maintenance
-- (docs/beautybook-mvp48/SCHEMA_STATE.json). Prisma only manages the "public" schema, so this table does not
-- create Prisma drift. Remove everything with: DROP SCHEMA glowme_ml CASCADE (reviews are untouched).
CREATE SCHEMA IF NOT EXISTS glowme_ml;

CREATE TABLE IF NOT EXISTS glowme_ml.review_absa_analyses (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id             uuid NOT NULL REFERENCES public.reviews(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  model_id              text NOT NULL,
  checkpoint_sha256     char(64) NOT NULL CHECK (checkpoint_sha256 ~ '^[0-9a-f]{64}$'),
  taxonomy_version      text NOT NULL,
  preprocessing_version text NOT NULL,
  status                text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
  source                text NOT NULL CHECK (source IN ('REVIEW_CREATED', 'BACKFILL')),
  attempts              integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at          timestamptz(3) NOT NULL DEFAULT now(),
  locked_until          timestamptz(3),
  error_retryable       boolean NOT NULL DEFAULT true,
  error_code            text CHECK (error_code IS NULL OR error_code ~ '^[A-Z_]{3,48}$'),
  error_detail          text CHECK (error_detail IS NULL OR length(error_detail) <= 300),
  text_sha256           char(64) CHECK (text_sha256 IS NULL OR text_sha256 ~ '^[0-9a-f]{64}$'),
  service_quality       text CHECK (service_quality IN ('NOT_MENTIONED', 'POS', 'NEG', 'NEU')),
  staff_attitude        text CHECK (staff_attitude IN ('NOT_MENTIONED', 'POS', 'NEG', 'NEU')),
  wait_time             text CHECK (wait_time IN ('NOT_MENTIONED', 'POS', 'NEG', 'NEU')),
  price                 text CHECK (price IN ('NOT_MENTIONED', 'POS', 'NEG', 'NEU')),
  probabilities         jsonb,
  n_tokens              integer CHECK (n_tokens IS NULL OR n_tokens > 0),
  truncated             boolean,
  requested_at          timestamptz(3) NOT NULL DEFAULT now(),
  started_at            timestamptz(3),
  completed_at          timestamptz(3),
  created_at            timestamptz(3) NOT NULL DEFAULT now(),
  updated_at            timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT review_absa_one_result_per_model UNIQUE (review_id, model_id, checkpoint_sha256),
  CONSTRAINT review_absa_completed_is_complete CHECK (status <> 'COMPLETED' OR (
    service_quality IS NOT NULL AND staff_attitude IS NOT NULL AND wait_time IS NOT NULL AND price IS NOT NULL
    AND probabilities IS NOT NULL AND text_sha256 IS NOT NULL AND completed_at IS NOT NULL)),
  CONSTRAINT review_absa_processing_has_lease CHECK (status <> 'PROCESSING' OR locked_until IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS review_absa_queue_idx
  ON glowme_ml.review_absa_analyses (available_at, id) WHERE status IN ('PENDING', 'PROCESSING', 'FAILED');
CREATE INDEX IF NOT EXISTS review_absa_model_status_idx
  ON glowme_ml.review_absa_analyses (model_id, checkpoint_sha256, status);

COMMENT ON TABLE glowme_ml.review_absa_analyses IS
  'AI (PhoBERT E1) aspect sentiment per review and model version. Predictions, not human-verified labels.';
