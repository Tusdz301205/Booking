ALTER TABLE "users" ADD COLUMN "google_subject" TEXT;
CREATE UNIQUE INDEX "users_google_subject_key" ON "users"("google_subject");

CREATE TABLE "password_reset_codes" (
  "id" UUID NOT NULL,
  "email_hash" TEXT NOT NULL,
  "user_id" UUID,
  "code_hash" TEXT NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "consumed_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "password_reset_codes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "password_reset_codes_attempts_check" CHECK ("attempts" BETWEEN 0 AND 5),
  CONSTRAINT "password_reset_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "password_reset_codes_email_hash_created_at_idx" ON "password_reset_codes"("email_hash", "created_at");
CREATE INDEX "password_reset_codes_user_id_idx" ON "password_reset_codes"("user_id");
CREATE INDEX "password_reset_codes_expires_at_idx" ON "password_reset_codes"("expires_at");
