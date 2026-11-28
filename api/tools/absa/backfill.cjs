'use strict';
// Queue existing reviews that have text but no E1 result yet. DRY RUN BY DEFAULT.
//   node --env-file=.env.dataset tools/absa/backfill.cjs [--branch <uuid> | --business <uuid>] [--limit N]
//   node --env-file=.env.dataset tools/absa/backfill.cjs ... --execute --expect <N>   (N = "to queue" shown by the dry run)
//   node --env-file=.env.dataset tools/absa/backfill.cjs --retry-failed [--execute --expect <N>]  (re-queue terminal failures)
// Never touches reviews, never creates results itself (the worker does), never queues rating-only reviews,
// never duplicates (unique per review+model+checkpoint), and does not run automatically.
const { connect, model, storeReady, args, UUID } = require('./absa-db.cjs');

(async () => {
  const opts = args(process.argv.slice(2), { branch: 'value', business: 'value', limit: 'value', 'retry-failed': 'flag', execute: 'flag', expect: 'value' });
  if (opts.branch && !UUID.test(opts.branch)) throw new Error('--branch must be a UUID');
  if (opts.business && !UUID.test(opts.business)) throw new Error('--business must be a UUID');
  if (opts.branch && opts.business) throw new Error('Use --branch or --business, not both');
  const limit = opts.limit === undefined ? null : Number(opts.limit);
  if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 100000)) throw new Error('--limit must be 1..100000');
  if (opts.execute && (opts.expect === undefined || !/^\d+$/.test(opts.expect))) throw new Error('--execute requires --expect <count from the dry run>');
  const m = await model(), { client, target } = await connect();
  try {
    if (!await storeReady(client)) throw new Error('ABSA store is not installed; run tools/absa/setup-store.cjs --execute first');
    const params = [m.id, m.checkpointSha256];
    let scope = "b.status = 'COMPLETED'";
    if (opts.branch) { params.push(opts.branch); scope += ` AND b.branch_id = $${params.length}::uuid`; }
    if (opts.business) { params.push(opts.business); scope += ` AND br.business_id = $${params.length}::uuid`; }
    const from = `FROM public.reviews r JOIN public.bookings b ON b.id = r.booking_id JOIN public.branches br ON br.id = b.branch_id
      LEFT JOIN glowme_ml.review_absa_analyses a ON a.review_id = r.id AND a.model_id = $1 AND a.checkpoint_sha256 = $2 WHERE ${scope}`;
    const hasText = "btrim(coalesce(r.comment, '')) <> ''";
    const c = (await client.query(`SELECT count(*)::int AS reviews, count(*) FILTER (WHERE ${hasText})::int AS with_text,
        count(*) FILTER (WHERE NOT (${hasText}))::int AS rating_only,
        count(*) FILTER (WHERE a.status = 'COMPLETED')::int AS completed,
        count(*) FILTER (WHERE a.status IN ('PENDING', 'PROCESSING') OR (a.status = 'FAILED' AND a.error_retryable))::int AS in_progress,
        count(*) FILTER (WHERE a.status = 'FAILED' AND NOT a.error_retryable)::int AS failed_terminal,
        count(*) FILTER (WHERE a.id IS NULL AND ${hasText})::int AS missing ${from}`, params)).rows[0];
    const toQueue = opts['retry-failed'] ? c.failed_terminal : Math.min(c.missing, limit ?? c.missing);
    console.log(`Database: ${target}`);
    console.log(`Model: ${m.id} ${m.checkpointSha256.slice(0, 12)}… (${m.taxonomyVersion})`);
    console.log(`Scope: ${opts.branch ? 'branch ' + opts.branch : opts.business ? 'business ' + opts.business : 'all completed-booking reviews'}`);
    console.table({ reviews: c.reviews, with_text: c.with_text, rating_only_skipped: c.rating_only, already_completed: c.completed,
      queued_or_processing: c.in_progress, failed_terminal: c.failed_terminal, missing_result: c.missing });
    console.log(`${opts['retry-failed'] ? 'Terminal failures to re-queue' : 'Reviews to queue'}: ${toQueue}`);
    if (!opts.execute) { console.log(`Dry run only. To proceed: add --execute --expect ${toQueue}`); return; }
    if (Number(opts.expect) !== toQueue) throw new Error(`Confirmation mismatch: --expect ${opts.expect} but the current count is ${toQueue}; nothing was written`);
    await client.query('BEGIN');
    let changed;
    if (opts['retry-failed']) {
      changed = (await client.query(`UPDATE glowme_ml.review_absa_analyses a SET status = 'PENDING', attempts = 0, error_code = NULL, error_detail = NULL,
          error_retryable = true, available_at = now(), locked_until = NULL, updated_at = now()
        FROM public.reviews r JOIN public.bookings b ON b.id = r.booking_id JOIN public.branches br ON br.id = b.branch_id
        WHERE a.review_id = r.id AND a.model_id = $1 AND a.checkpoint_sha256 = $2 AND a.status = 'FAILED' AND NOT a.error_retryable AND ${scope}`, params)).rowCount;
    } else {
      params.push(m.taxonomyVersion, m.preprocessingVersion, toQueue);
      const n = params.length;
      changed = (await client.query(`INSERT INTO glowme_ml.review_absa_analyses (review_id, model_id, checkpoint_sha256, taxonomy_version, preprocessing_version, source)
        SELECT r.id, $1, $2, $${n - 2}, $${n - 1}, 'BACKFILL' ${from} AND a.id IS NULL AND ${hasText}
        ORDER BY r.created_at, r.id LIMIT $${n}
        ON CONFLICT (review_id, model_id, checkpoint_sha256) DO NOTHING`, params)).rowCount;
    }
    if (changed !== toQueue) { await client.query('ROLLBACK'); throw new Error(`Expected ${toQueue} rows but ${changed} changed (concurrent activity?); rolled back`); }
    await client.query('COMMIT');
    console.log(`${changed} reviews queued. The API worker (ABSA_WORKER_ENABLED=true) and the E1 service process them in the background.`);
  } finally { await client.end(); }
})().catch(error => { console.error(`backfill failed: ${error.message}`); process.exitCode = 1; });
