-- Keep legacy entries without a snapshot. New snapshots must be complete:
-- PostgreSQL CHECK accepts NULL, so comparisons alone cannot enforce this.
-- One ALTER is atomic and validates existing rows; it fails without modifying
-- ledger data if any partial/invalid snapshot needs investigation first.
ALTER TABLE "wallet_transfers"
  DROP CONSTRAINT "ledger_after_values",
  ADD CONSTRAINT "ledger_after_values" CHECK (
    (wallet_version IS NULL AND available_after_vnd IS NULL AND held_after_vnd IS NULL)
    OR (
      wallet_id IS NOT NULL
      AND wallet_version IS NOT NULL
      AND available_after_vnd IS NOT NULL
      AND held_after_vnd IS NOT NULL
      AND wallet_version > 0
      AND available_after_vnd >= 0
      AND held_after_vnd >= 0
    )
  );
