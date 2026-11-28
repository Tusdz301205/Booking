const { test } = require('node:test'), assert = require('node:assert/strict'), { createServer } = require('node:http');
const { reviewSetup } = require('./review-fixture.cjs');

test('AI review pipeline: real review commit, PostgreSQL queue, HTTP inference and tenant-scoped results', { timeout: 120000 }, async t => {
  Object.assign(process.env, { R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', R2_ACCESS_KEY_ID: 'TEST_ONLY', R2_SECRET_ACCESS_KEY: 'TEST_ONLY', R2_BUCKET_NAME: 'test-only', R2_ENDPOINT: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com' });
  require('@nestjs/common').Logger.overrideLogger(false);
  const { app, db, f, customer, call, make } = await reviewSetup();
  const { AbsaStoreService } = await import('../../dist/reviews/absa/absa-store.service.js');
  const { AbsaWorker } = await import('../../dist/reviews/absa/absa.worker.js');
  const { AbsaClient } = await import('../../dist/reviews/absa/absa-client.js');
  const { E1_MODEL, ABSA_ASPECTS, ABSA_LABELS } = await import('../../dist/reviews/absa/absa.contract.js');
  const { absaConfig } = await import('../../dist/reviews/absa/absa.config.js');
  const store = app.get(AbsaStoreService), worker = app.get(AbsaWorker), seen = [];
  let unavailable = false, saved;
  const token = 'TEST-ONLY-INFERENCE-SERVICE-TOKEN';
  const server = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.headers['x-absa-token'] !== token) { res.statusCode = 401; res.end('{}'); return; }
    if (unavailable) { res.statusCode = 503; res.end('{}'); return; }
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString()); seen.push(...body.reviews);
    const labels = { SERVICE_QUALITY: 'POS', STAFF_ATTITUDE: 'POS', WAIT_TIME: 'NEG', PRICE: 'NEU' };
    res.end(JSON.stringify({ model: { id: E1_MODEL.id, checkpoint_sha256: E1_MODEL.checkpointSha256, taxonomy_version: E1_MODEL.taxonomyVersion, preprocessing_version: E1_MODEL.preprocessingVersion, aspects: ABSA_ASPECTS, labels: ABSA_LABELS },
      items: body.reviews.map(r => ({ id: r.id, status: 'ok', labels, probabilities: Object.fromEntries(ABSA_ASPECTS.map(a => [a, Object.fromEntries(ABSA_LABELS.map(l => [l, l === labels[a] ? 0.91 : 0.03]))])), n_tokens: 12, truncated: false })) }));
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const serviceUrl = 'http://127.0.0.1:' + server.address().port;
    worker.config = absaConfig({ NODE_ENV: 'development', ABSA_WORKER_ENABLED: 'true', ABSA_SERVICE_URL: serviceUrl, ABSA_SERVICE_TOKEN: token });
    worker.client = new AbsaClient({ serviceUrl, token, model: E1_MODEL, timeoutMs: 5000 });
    const queue = async id => db.$queryRaw`SELECT id::text, review_id::text, status, attempts, error_retryable, error_code FROM glowme_ml.review_absa_analyses WHERE review_id=${id}::uuid`;
    const create = async comment => { const booking = await make(); const r = await call('POST', 'reviews', { bookingId: booking.id, rating: 4, ...(comment === undefined ? {} : { comment }) }); const body = await r.json(); assert.equal(r.status, 201, JSON.stringify(body)); return body; };
    await t.test('new comment queues exactly once after commit; rating-only review skips AI', async () => {
      saved = await create('Dịch vụ tốt, nhân viên thân thiện nhưng chờ hơi lâu.');
      const rows = await queue(saved.id); assert.equal(rows.length, 1); assert.equal(rows[0].status, 'PENDING');
      assert.equal(await store.enqueue(saved.id), 'EXISTS'); assert.equal((await queue(saved.id)).length, 1);
      const rating = await create(); assert.equal((await queue(rating.id)).length, 0);
    });
    await t.test('worker uses authenticated HTTP and stores real SQL result; subsequent batch is empty', async () => {
      const result = await worker.runBatch(); assert.equal(result.claimed, 1); assert.equal(result.completed, 1); assert.equal(result.failed, 0);
      assert.deepEqual(seen, [{ id: saved.id, text: saved.comment }]); assert.equal((await queue(saved.id))[0].status, 'COMPLETED');
      assert.equal((await worker.runBatch()).claimed, 0);
    });
    await t.test('Owner summary/list read pinned results; customer, foreign owner and invalid inputs are rejected', async () => {
      const route = 'reviews/manage/absa/', query = '?branchId=' + f.branch.id;
      const r = await call('GET', route + 'summary' + query, null, f.ownerToken), summary = await r.json();
      assert.equal(r.status, 200, JSON.stringify(summary)); assert.equal(summary.totals.reviews, 2); assert.equal(summary.totals.analyzed, 1); assert.equal(summary.totals.noText, 1);
      assert.equal(summary.aspects.find(a => a.aspect === 'WAIT_TIME').counts.NEG, 1);
      const list = await call('GET', route + 'reviews' + query + '&status=ANALYZED&sentiment=NEG', null, f.ownerToken);
      const page = await list.json(); assert.equal(list.status, 200, JSON.stringify(page)); assert.equal(page.total, 1); assert.equal(page.items[0].id, saved.id); assert.equal(page.items[0].absa.stale, false);
      assert.equal((await call('GET', route + 'summary' + query, null, customer.token)).status, 404);
      const foreign = await require('./booking-fixture.cjs').bookingFixture(db, 1);
      assert.equal((await call('GET', route + 'reviews' + query, null, foreign.ownerToken)).status, 404);
      for (const suffix of ['&from=2026-02-30', '&from=2026-11-10&to=2026-11-01', '&rating=6']) assert.equal((await call('GET', route + 'summary' + query + suffix, null, f.ownerToken)).status, 400);
      assert.equal((await call('GET', route + 'reviews' + query + '&limit=500', null, f.ownerToken)).status, 400);
    });
    await t.test('service outage leaves the review saved and the job retryable; recovery completes it', async () => {
      const review = await create('Giá hợp lý.'); unavailable = true;
      const result = await worker.runBatch(); assert.equal(result.completed, 0); assert.equal(result.failed, 1); assert.ok(await db.review.findUnique({ where: { id: review.id } }));
      const job = (await queue(review.id))[0]; assert.equal(job.error_retryable, true); assert.equal(job.status, 'FAILED');
      assert.equal((await worker.runBatch()).claimed, 0);
      await db.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET available_at=now()-interval '1 second' WHERE id=${job.id}::uuid`;
      unavailable = false; assert.equal((await worker.runBatch()).completed, 1);
    });
    await t.test('enqueue failure cannot turn a committed review into a failed request', async () => {
      const enqueue = store.enqueue; store.enqueue = async () => { throw new Error('TEST ONLY enqueue unavailable'); };
      try { const review = await create('Không mất đánh giá khi AI lỗi.'); assert.ok(await db.review.findUnique({ where: { id: review.id } })); assert.equal((await queue(review.id)).length, 0); }
      finally { store.enqueue = enqueue; }
    });
    await t.test('concurrent claims are disjoint and an old attempt cannot overwrite a reclaimed job', async () => {
      const review = await create('Nhân viên chu đáo.');
      const batches = await Promise.all([store.claim(1, 10000, 5), store.claim(1, 10000, 5)]); assert.equal(batches.flat().length, 1);
      const old = batches.flat()[0]; assert.equal(old.reviewId, review.id);
      await db.$executeRaw`UPDATE glowme_ml.review_absa_analyses SET locked_until=now()-interval '1 second' WHERE id=${old.id}::uuid`;
      const [next] = await store.claim(1, 10000, 5); assert.equal(next.attempts, old.attempts + 1);
      assert.equal(await store.fail(old, 'OLD_WORKER', 'stale', false, 5, 0), false); assert.equal(await store.fail(next, 'NO_TEXT', 'terminal fixture', false, 5, 0), true);
    });
  } finally { await worker.onModuleDestroy(); await new Promise(resolve => server.close(resolve)); await app.close(); }
});
