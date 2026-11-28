const assert = require('node:assert/strict');
exports.verifyLedgerSnapshotCheck = async (client, expression) => {
  const {rows: [result]} = await client.query(`
    WITH cases AS (
      SELECT wallet_id,wallet_version,available_after_vnd,held_after_vnd
      FROM (VALUES (NULL::uuid),('00000000-0000-4000-8000-000000000001'::uuid)) w(wallet_id)
      CROSS JOIN (VALUES (NULL::int),(-1),(0),(1)) v(wallet_version)
      CROSS JOIN (VALUES (NULL::bigint),(-1),(0),(1)) a(available_after_vnd)
      CROSS JOIN (VALUES (NULL::bigint),(-1),(0),(1)) h(held_after_vnd)
    ), evaluated AS (
      SELECT (${expression}) AS actual,
        CASE
          WHEN num_nonnulls(wallet_version,available_after_vnd,held_after_vnd)=0 THEN true
          WHEN wallet_id IS NULL OR num_nonnulls(wallet_version,available_after_vnd,held_after_vnd)<>3 THEN false
          ELSE wallet_version>0 AND available_after_vnd>=0 AND held_after_vnd>=0
        END AS expected
      FROM cases
    )
    SELECT count(*)::int AS combinations,
      count(*) FILTER (WHERE actual IS NULL)::int AS null_results,
      count(*) FILTER (WHERE actual IS DISTINCT FROM expected)::int AS mismatches
    FROM evaluated`);
  assert.equal(result.combinations, 128);
  assert.equal(result.null_results, 0, 'CHECK must not accept a partial snapshot through UNKNOWN');
  assert.equal(result.mismatches, 0, 'Only absent or complete nonnegative snapshots are valid');
  return result;
};
