-- Additive only. No account is marked verified and no existing data is rewritten.
CREATE TABLE registration_challenges (
 id uuid PRIMARY KEY, email text NOT NULL, email_hash text NOT NULL,
 full_name text NOT NULL, password_hash text NOT NULL, account_type text NOT NULL,
 code_hash text NOT NULL, expires_at timestamptz(3) NOT NULL,
 attempts integer NOT NULL DEFAULT 0, consumed_at timestamptz(3),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT registration_challenge_values CHECK (
  attempts BETWEEN 0 AND 5 AND account_type IN ('CUSTOMER','BUSINESS_OWNER')
  AND length(code_hash)=64 AND length(email_hash)=64
 )
);
CREATE INDEX registration_challenges_email_hash_created_at_idx ON registration_challenges(email_hash,created_at);
CREATE INDEX registration_challenges_expires_at_idx ON registration_challenges(expires_at);
CREATE TABLE security_budgets (
 id text PRIMARY KEY, attempts integer NOT NULL CHECK(attempts>0),
 expires_at timestamptz(3) NOT NULL
);
CREATE INDEX security_budgets_expires_at_idx ON security_budgets(expires_at);
