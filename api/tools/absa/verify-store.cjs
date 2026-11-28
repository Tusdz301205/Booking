'use strict';
// SQL-level verification of the real AbsaStoreService against a DISPOSABLE database (name must contain "absa_e2e").
// Uses a separate model id ("verify-store-test") so real E1 rows are never touched, and deletes its rows afterwards.
//   ABSA_TEST_DIST=.local/absa-e2e/dist node --env-file=<e2e env> tools/absa/verify-store.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const dist = path.resolve(process.env.ABSA_TEST_DIST || path.join(__dirname, '../../dist'));
const load = rel => import(pathToFileURL(path.join(dist, rel)).href);

(async () => {
  const db = new URL(process.env.DATABASE_URL || 'postgresql://invalid/none');
  assert.match(db.pathname, /absa_e2e/, 'refusing to run outside a disposable *absa_e2e* database');
  const { PrismaService } = await load('prisma/prisma.service.js');
  const { AbsaStoreService } = await load('reviews/absa/absa-store.service.js');
  const prisma = new PrismaService(), store = new AbsaStoreService(prisma), client = prisma.client;
  store.model = { ...store.model, id: 'verify-store-test' };
  const results = [];
  const check = async (name, fn) => { await fn(); results.push(name); console.log(`PASS ${name}`); };
  const row = async id => (await client.$queryRaw`SELECT status, attempts, error_retryable, error_code, locked_until, available_at FROM glowme_ml.review_absa_analyses WHERE id = ${id}::uuid`)[0];
  const prediction = { labels: { SERVICE_QUALITY: 'POS', STAFF_ATTITUDE: 'NOT_MENTIONED', WAIT_TIME: 'NEG', PRICE: 'NEU' },
    probabilities: { SERVICE_QUALITY: { NOT_MENTIONED: 0.1, POS: 0.7, NEG: 0.1, NEU: 0.1 }, STAFF_ATTITUDE: { NOT_MENTIONED: 0.9, POS: 0.04, NEG: 0.03, NEU: 0.03 },
      WAIT_TIME: { NOT_MENTIONED: 0.1, POS: 0.1, NEG: 0.7, NEU: 0.1 }, PRICE: { NOT_MENTIONED: 0.1, POS: 0.1, NEG: 0.1, NEU: 0.7 } }, nTokens: 12, truncated: false };
  const cleanup = () => client.$executeRaw`DELETE FROM glowme_ml.review_absa_analyses WHERE model_id = 'verify-store-test'`;
  try {
    assert.equal(await store.isReady(), true, 'store must be installed');
    await cleanup();
    const withText = (await client.$queryRaw`SELECT id::text AS id FROM reviews WHERE btrim(coalesce(comment, '')) <> '' ORDER BY id LIMIT 12`).map(r => r.id);
    const ratingOnly = (await client.$queryRaw`SELECT id::text AS id FROM reviews WHERE btrim(coalesce(comment, '')) = '' LIMIT 1`).map(r => r.id);
    const reviewsBefore = (await client.$queryRaw`SELECT md5(string_agg(id::text || rating || coalesce(comment, '') || updated_at::text, '|' ORDER BY id)) AS h FROM reviews`)[0].h;

    await check('enqueue is idempotent and skips rating-only reviews', async () => {
      assert.equal(await store.enqueue(withText[0]), 'QUEUED');
      assert.equal(await store.enqueue(withText[0]), 'EXISTS');
      assert.equal(await store.enqueue(ratingOnly[0]), 'NO_TEXT');
      assert.equal(await store.enqueue('not-a-uuid'), 'ERROR');
      assert.equal((await client.$queryRaw`SELECT count(*)::int AS n FROM glowme_ml.review_absa_analyses WHERE model_id = 'verify-store-test'`)[0].n, 1);
    });
    await check('concurrent claims never hand out the same job (SKIP LOCKED)', async () => {
      for (const id of withText.slice(1, 8)) assert.equal(await store.enqueue(id), 'QUEUED');
      const [a, b] = await Promise.all([store.claim(4, 60000, 5), store.claim(4, 60000, 5)]);
      const ids = [...a, ...b].map(c => c.id);
      assert.equal(ids.length, 8); assert.equal(new Set(ids).size, 8);
      assert.ok([...a, ...b].every(c => c.attempts === 1));
    });
    const claimed = (await client.$queryRaw`SELECT id::text AS id, review_id::text AS "reviewId", attempts FROM glowme_ml.review_absa_analyses WHERE model_id = 'verify-store-test' AND status = 'PROCESSING' ORDER BY id`);
    await check('completion is fenced on (PROCESSING, attempts) and stores labels + text hash', async () => {
      assert.equal(await store.complete(claimed[0], prediction, 'a'.repeat(64)), true);
      assert.equal(await store.complete(claimed[0], prediction, 'a'.repeat(64)), false);
      const r = await row(claimed[0].id);
      assert.equal(r.status, 'COMPLETED'); assert.equal(r.locked_until, null);
    });
    await check('retryable failure backs off, then becomes claimable again with attempts+1', async () => {
      assert.equal(await store.fail(claimed[1], 'SERVICE_UNAVAILABLE', 'down', true, 5, 60000), true);
      let r = await row(claimed[1].id);
      assert.equal(r.status, 'FAILED'); assert.equal(r.error_retryable, true); assert.ok(r.available_at > new Date());
      for (const c of claimed.slice(2)) await store.fail(c, 'NO_TEXT', 'terminal', false, 5, 0);
      assert.equal((await store.claim(10, 60000, 5)).length, 0, 'nothing due during backoff');
      await client.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET available_at = now() - interval '1 second' WHERE id = ${claimed[1].id}::uuid`;
      const again = await store.claim(10, 60000, 5);
      assert.deepEqual(again.map(c => [c.id, c.attempts]), [[claimed[1].id, 2]]);
      r = await row(claimed[2].id); assert.equal(r.error_retryable, false);
    });
    await check('expired lease is reclaimed; the stale worker cannot overwrite the new attempt', async () => {
      const job = (await client.$queryRaw`SELECT id::text AS id, review_id::text AS "reviewId", attempts FROM glowme_ml.review_absa_analyses WHERE id = ${claimed[1].id}::uuid`)[0];
      await client.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET locked_until = now() - interval '1 second' WHERE id = ${job.id}::uuid`;
      const reclaimed = await store.claim(10, 60000, 5);
      assert.deepEqual(reclaimed.map(c => c.attempts), [3]);
      assert.equal(await store.complete(job, prediction, 'b'.repeat(64)), false, 'old attempt fenced out');
      assert.equal(await store.complete(reclaimed[0], prediction, 'b'.repeat(64)), true);
    });
    await check('a lease that expires after the final attempt ends FAILED (PROCESSING_TIMEOUT), never stuck', async () => {
      assert.equal(await store.enqueue(withText[8]), 'QUEUED');
      const [c1] = await store.claim(1, 60000, 1);
      await client.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET locked_until = now() - interval '1 second' WHERE id = ${c1.id}::uuid`;
      assert.equal((await store.claim(5, 60000, 1)).length, 0);
      const r = await row(c1.id);
      assert.equal(r.status, 'FAILED'); assert.equal(r.error_code, 'PROCESSING_TIMEOUT'); assert.equal(r.error_retryable, false);
    });
    await check('database constraints reject incomplete COMPLETED rows and duplicates', async () => {
      await assert.rejects(client.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET status = 'COMPLETED', service_quality = NULL WHERE id = ${claimed[2].id}::uuid`);
      await assert.rejects(client.$executeRaw`INSERT INTO glowme_ml.review_absa_analyses (review_id, model_id, checkpoint_sha256, taxonomy_version, preprocessing_version, source)
        VALUES (${withText[0]}::uuid, 'verify-store-test', ${store.model.checkpointSha256}, 'beauty-4-v1', 'prep-v1', 'BACKFILL')`);
      await assert.rejects(client.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET price = 'MIXED' WHERE id = ${claimed[0].id}::uuid`);
    });
    await check('reviews table is unchanged by the store', async () => {
      const after = (await client.$queryRaw`SELECT md5(string_agg(id::text || rating || coalesce(comment, '') || updated_at::text, '|' ORDER BY id)) AS h FROM reviews`)[0].h;
      assert.equal(after, reviewsBefore);
    });
  } finally {
    await cleanup();
    await client.$disconnect?.();
  }
  console.log(`verify-store: ${results.length}/8 checks passed`);
  process.exit(results.length === 8 ? 0 : 1);
})().catch(error => { console.error(`verify-store FAILED: ${error.stack || error.message}`); process.exit(1); });
