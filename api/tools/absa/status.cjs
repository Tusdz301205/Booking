'use strict';
// Read-only status of the ABSA pipeline, including full model compatibility.
//   node --env-file=.env.dataset tools/absa/status.cjs
const { connect, model, storeReady } = require('./absa-db.cjs');

async function health(expected, {env = process.env, fetchImpl = fetch} = {}) {
  const url = env.ABSA_SERVICE_URL;
  if (!url) return { status: 'not configured (ABSA_SERVICE_URL)' };
  const token = env.ABSA_SERVICE_TOKEN;
  if (!token) return { status: 'not configured (ABSA_SERVICE_TOKEN)' };
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchImpl(url.replace(/\/+$/, '') + '/health', { signal: controller.signal, headers: { 'X-ABSA-Token': token } });
    if (!response.ok) return { status: response.status === 401 ? 'unauthorized' : 'unhealthy', error: response.status === 401 ? 'SERVICE_UNAUTHORIZED' : `HTTP_${response.status}` };
    const body = await response.json();
    const actual = body.model;
    const compatible = body.status === 'ok' && actual?.id === expected.id && actual?.checkpoint_sha256 === expected.checkpointSha256
      && actual?.taxonomy_version === expected.taxonomyVersion && actual?.preprocessing_version === expected.preprocessingVersion;
    return { status: compatible ? 'ready' : 'incompatible', expected_model: expected.id, expected_checkpoint: expected.checkpointSha256,
      model: actual?.id, checkpoint: actual?.checkpoint_sha256, taxonomy: actual?.taxonomy_version, preprocessing: actual?.preprocessing_version, device: actual?.device, uptime_s: body.uptime_s };
  } catch { return { status: 'unreachable', error: controller.signal.aborted ? 'timeout' : 'health request failed' }; }
  finally { clearTimeout(timer); }
}

module.exports = {health};
if (require.main === module) (async () => {
  const m = await model(), { client, target } = await connect();
  try {
    console.log(`Database: ${target}`);
    const ready = await storeReady(client);
    console.log(`Store: ${ready ? 'installed' : 'missing (run tools/absa/setup-store.cjs --execute)'}`);
    if (ready) {
      const rows = (await client.query(`SELECT status, error_retryable, count(*)::int AS n FROM glowme_ml.review_absa_analyses
        WHERE model_id = $1 AND checkpoint_sha256 = $2 GROUP BY 1, 2 ORDER BY 1, 2`, [m.id, m.checkpointSha256])).rows;
      console.table(rows);
      const errors = (await client.query(`SELECT error_code, count(*)::int AS n FROM glowme_ml.review_absa_analyses
        WHERE model_id = $1 AND checkpoint_sha256 = $2 AND status = 'FAILED' GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, [m.id, m.checkpointSha256])).rows;
      if (errors.length) console.table(errors);
      const other = (await client.query(`SELECT model_id, left(checkpoint_sha256, 12) AS checkpoint, count(*)::int AS n FROM glowme_ml.review_absa_analyses
        WHERE NOT (model_id = $1 AND checkpoint_sha256 = $2) GROUP BY 1, 2`, [m.id, m.checkpointSha256])).rows;
      if (other.length) { console.log('Rows of OTHER model versions (kept, not shown to Owners):'); console.table(other); }
    }
    console.log('ABSA service:', await health(m));
    console.log(`Worker setting: ABSA_WORKER_ENABLED=${process.env.ABSA_WORKER_ENABLED ?? '(unset)'}`);
  } finally { await client.end(); }
})().catch(error => { console.error(`status failed: ${error.message}`); process.exitCode = 1; });
