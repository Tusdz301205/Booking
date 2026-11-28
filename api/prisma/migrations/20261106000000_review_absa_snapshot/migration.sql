-- Preserve the SQL-owned review AI module from the GlowMe snapshot.
-- Application Prisma models remain in public; this module is loaded separately.
CREATE SCHEMA IF NOT EXISTS glowme_ml;

CREATE TABLE glowme_ml.review_absa_analyses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    review_id uuid NOT NULL,
    model_id text NOT NULL,
    checkpoint_sha256 character(64) NOT NULL,
    taxonomy_version text NOT NULL,
    preprocessing_version text NOT NULL,
    status text DEFAULT 'PENDING'::text NOT NULL,
    source text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    available_at timestamp(3) with time zone DEFAULT now() NOT NULL,
    locked_until timestamp(3) with time zone,
    error_retryable boolean DEFAULT true NOT NULL,
    error_code text,
    error_detail text,
    text_sha256 character(64),
    service_quality text,
    staff_attitude text,
    wait_time text,
    price text,
    probabilities jsonb,
    n_tokens integer,
    truncated boolean,
    requested_at timestamp(3) with time zone DEFAULT now() NOT NULL,
    started_at timestamp(3) with time zone,
    completed_at timestamp(3) with time zone,
    created_at timestamp(3) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(3) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT review_absa_analyses_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT review_absa_analyses_checkpoint_sha256_check CHECK ((checkpoint_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT review_absa_analyses_error_code_check CHECK (((error_code IS NULL) OR (error_code ~ '^[A-Z_]{3,48}$'::text))),
    CONSTRAINT review_absa_analyses_error_detail_check CHECK (((error_detail IS NULL) OR (length(error_detail) <= 300))),
    CONSTRAINT review_absa_analyses_n_tokens_check CHECK (((n_tokens IS NULL) OR (n_tokens > 0))),
    CONSTRAINT review_absa_analyses_price_check CHECK ((price = ANY (ARRAY['NOT_MENTIONED'::text, 'POS'::text, 'NEG'::text, 'NEU'::text]))),
    CONSTRAINT review_absa_analyses_service_quality_check CHECK ((service_quality = ANY (ARRAY['NOT_MENTIONED'::text, 'POS'::text, 'NEG'::text, 'NEU'::text]))),
    CONSTRAINT review_absa_analyses_source_check CHECK ((source = ANY (ARRAY['REVIEW_CREATED'::text, 'BACKFILL'::text]))),
    CONSTRAINT review_absa_analyses_staff_attitude_check CHECK ((staff_attitude = ANY (ARRAY['NOT_MENTIONED'::text, 'POS'::text, 'NEG'::text, 'NEU'::text]))),
    CONSTRAINT review_absa_analyses_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'PROCESSING'::text, 'COMPLETED'::text, 'FAILED'::text]))),
    CONSTRAINT review_absa_analyses_text_sha256_check CHECK (((text_sha256 IS NULL) OR (text_sha256 ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT review_absa_analyses_wait_time_check CHECK ((wait_time = ANY (ARRAY['NOT_MENTIONED'::text, 'POS'::text, 'NEG'::text, 'NEU'::text]))),
    CONSTRAINT review_absa_completed_is_complete CHECK (((status <> 'COMPLETED'::text) OR ((service_quality IS NOT NULL) AND (staff_attitude IS NOT NULL) AND (wait_time IS NOT NULL) AND (price IS NOT NULL) AND (probabilities IS NOT NULL) AND (text_sha256 IS NOT NULL) AND (completed_at IS NOT NULL)))),
    CONSTRAINT review_absa_processing_has_lease CHECK (((status <> 'PROCESSING'::text) OR (locked_until IS NOT NULL)))
);

ALTER TABLE ONLY glowme_ml.review_absa_analyses
    ADD CONSTRAINT review_absa_analyses_pkey PRIMARY KEY (id);

ALTER TABLE ONLY glowme_ml.review_absa_analyses
    ADD CONSTRAINT review_absa_one_result_per_model UNIQUE (review_id, model_id, checkpoint_sha256);

ALTER TABLE ONLY glowme_ml.review_absa_analyses
    ADD CONSTRAINT review_absa_analyses_review_id_fkey FOREIGN KEY (review_id) REFERENCES public.reviews(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

CREATE INDEX review_absa_model_status_idx ON glowme_ml.review_absa_analyses USING btree (model_id, checkpoint_sha256, status);

CREATE INDEX review_absa_queue_idx ON glowme_ml.review_absa_analyses USING btree (available_at, id) WHERE (status = ANY (ARRAY['PENDING'::text, 'PROCESSING'::text, 'FAILED'::text]));
