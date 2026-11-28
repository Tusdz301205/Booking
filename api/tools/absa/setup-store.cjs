'use strict';
// Install the sidecar ABSA store (schema glowme_ml). Dry run by default; --execute applies the idempotent SQL.
//   node --env-file=.env.dataset tools/absa/setup-store.cjs            (shows the plan)
//   node --env-file=.env.dataset tools/absa/setup-store.cjs --execute  (creates schema/table/indexes if missing)
const fs = require('node:fs'), path = require('node:path');
const { connect, storeReady, args } = require('./absa-db.cjs');

(async () => {
  const opts = args(process.argv.slice(2), { execute: 'flag' });
  const sql = fs.readFileSync(path.join(__dirname, 'sql', '001_glowme_ml_review_absa.sql'), 'utf8');
  const { client, target } = await connect();
  try {
    const before = await storeReady(client);
    console.log(`Database: ${target}`);
    console.log(`Store glowme_ml.review_absa_analyses: ${before ? 'already installed' : 'missing'}`);
    if (!opts.execute) { console.log('Dry run only. Re-run with --execute to apply tools/absa/sql/001_glowme_ml_review_absa.sql (additive, idempotent).'); return; }
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log(`Applied. Store installed: ${await storeReady(client)}. No public table was altered.`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { await client.end(); }
})().catch(error => { console.error(`setup-store failed: ${error.message}`); process.exitCode = 1; });
