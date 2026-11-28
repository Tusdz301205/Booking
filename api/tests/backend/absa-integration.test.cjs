// PhoBERT Beauty v2 integration: contract validation, configuration, HTTP client, background worker, enqueue-after-create,
// and Owner read authorization. No database or model is needed (fakes); see tools/absa/verify-store.cjs for SQL.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const dist = process.env.ABSA_TEST_DIST ? path.resolve(process.env.ABSA_TEST_DIST) : path.join(__dirname, '../../dist');
const load = rel => import(pathToFileURL(path.join(dist, rel)).href);

const ASPECTS = ['SERVICE_QUALITY', 'STAFF_ATTITUDE', 'WAIT_TIME', 'PRICE'], LABELS = ['NOT_MENTIONED', 'POS', 'NEG', 'NEU'];
const SHA = '6146252c727eb76b966621f3496c422ba2590f782923386e300cf4dbb2f6b7cc';
const modelBlock = (over = {}) => ({ id: 'phobert-beauty-v2', seed: 42, checkpoint_sha256: SHA, taxonomy_version: 'beauty-4-v1', preprocessing_version: 'prep-v1', aspects: ASPECTS, labels: LABELS, ...over });
const probs = top => Object.fromEntries(LABELS.map(l => [l, l === top ? 0.91 : 0.03]));
const okItem = (id, labels = { SERVICE_QUALITY: 'POS', STAFF_ATTITUDE: 'NOT_MENTIONED', WAIT_TIME: 'NEG', PRICE: 'NEU' }) =>
  ({ id, status: 'ok', labels, probabilities: Object.fromEntries(ASPECTS.map(a => [a, probs(labels[a])])), n_tokens: 21, truncated: false });

test('contract: valid response is normalized; wrong model, taxonomy, labels, probabilities or ids are rejected', async () => {
  const { validatePredictResponse, AbsaServiceError } = await load('reviews/absa/absa.contract.js');
  const body = { model: modelBlock(), items: [okItem('r1'), { id: 'r2', status: 'error', error: { code: 'EMPTY_TEXT' } }] };
  const items = validatePredictResponse(body, ['r1', 'r2']);
  assert.equal(items[0].labels.WAIT_TIME, 'NEG'); assert.equal(items[0].nTokens, 21); assert.deepEqual(items[1], { id: 'r2', status: 'error', code: 'EMPTY_TEXT' });
  const mutations = {
    'retired model': b => { b.model.id = 'phobert-beauty-e1'; },
    'retired checkpoint': b => { b.model.checkpoint_sha256 = '3ef75e6d90ddf73fb382cf8dfaf2e6a12907366763a6cce044ad2c809be80580'; },
    'other checkpoint': b => { b.model.checkpoint_sha256 = '0'.repeat(64); },
    'other taxonomy': b => { b.model.taxonomy_version = 'demo-12'; },
    'reordered aspects': b => { b.model.aspects = [...ASPECTS].reverse(); },
    'MIXED label': b => { b.items[0].labels.PRICE = 'MIXED'; },
    'missing aspect': b => { delete b.items[0].labels.PRICE; delete b.items[0].probabilities.PRICE; },
    'probabilities not summing to 1': b => { b.items[0].probabilities.PRICE.NEU = 0.5; },
    'label is not argmax': b => { b.items[0].labels.PRICE = 'POS'; },
    'foreign id': b => { b.items[0].id = 'foreign'; },
    'duplicate id': b => { b.items[1] = okItem('r1'); },
    'missing item': b => { b.items.pop(); },
    'bad token metadata': b => { b.items[0].n_tokens = 0; },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const copy = structuredClone(body); mutate(copy);
    assert.throws(() => validatePredictResponse(copy, ['r1', 'r2']), e => e instanceof AbsaServiceError && e.retryable === true, name);
  }
});

test('config: disabled by default, in tests, or when misconfigured; never throws', async () => {
  const { absaConfig } = await load('reviews/absa/absa.config.js');
  const good = { ABSA_WORKER_ENABLED: 'true', ABSA_SERVICE_URL: 'http://127.0.0.1:8765/', ABSA_SERVICE_TOKEN: 'x'.repeat(32), NODE_ENV: 'development' };
  assert.equal(absaConfig({}).workerEnabled, false);
  const enabled = absaConfig(good);
  assert.equal(enabled.workerEnabled, true); assert.equal(enabled.serviceUrl, 'http://127.0.0.1:8765'); assert.equal(enabled.model.checkpointSha256, SHA);
  assert.equal(absaConfig({ ...good, NODE_ENV: 'test' }).workerEnabled, false);
  assert.equal(absaConfig({ ...good, ABSA_SERVICE_TOKEN: 'short' }).workerEnabled, false);
  assert.equal(absaConfig({ ...good, ABSA_BATCH_SIZE: '999' }).workerEnabled, false);
  assert.match(absaConfig({ ...good, ABSA_SERVICE_URL: 'ftp://x' }).disabledReason, /http/);
  assert.match(absaConfig({ ...good, ABSA_LEASE_MS: '30000', ABSA_REQUEST_TIMEOUT_MS: '60000' }).disabledReason, /LEASE/);
});

test('client: sends the token, maps timeouts, outages, 401, 4xx and 5xx to coded errors', async () => {
  const { AbsaClient } = await load('reviews/absa/absa-client.js');
  const { E1_MODEL } = await load('reviews/absa/absa.contract.js');
  let seen;
  const respond = (status, body) => async (url, init) => { seen = { url, init }; return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); };
  const client = fetchImpl => new AbsaClient({ serviceUrl: 'http://svc', token: 't'.repeat(30), timeoutMs: 50, model: E1_MODEL, fetchImpl });
  const items = await client(respond(200, { model: modelBlock(), items: [okItem('a')] })).predict([{ id: 'a', text: 'Tóc đẹp' }]);
  assert.equal(items[0].status, 'ok'); assert.equal(seen.url, 'http://svc/v1/absa/predict'); assert.equal(seen.init.headers['X-ABSA-Token'], 't'.repeat(30));
  const expectCode = async (fetchImpl, code, retryable) => { await assert.rejects(client(fetchImpl).predict([{ id: 'a', text: 'x' }]), e => e.code === code && e.retryable === retryable); };
  await expectCode(async () => { throw new TypeError('fetch failed'); }, 'SERVICE_UNAVAILABLE', true);
  await expectCode((url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))), 'SERVICE_TIMEOUT', true);
  await expectCode(respond(401, { error: { code: 'UNAUTHORIZED' } }), 'SERVICE_UNAUTHORIZED', true);
  await expectCode(respond(400, { error: { code: 'BAD_REQUEST' } }), 'SERVICE_REJECTED_REQUEST', false);
  await expectCode(respond(503, { error: { code: 'SEGMENTER_FAILED' } }), 'SEGMENTER_FAILED', true);
  await expectCode(respond(500, { error: { code: 'INFERENCE_FAILED' } }), 'SERVICE_ERROR', true);
  await expectCode(respond(200, { model: modelBlock({ checkpoint_sha256: '1'.repeat(64) }), items: [okItem('a')] }), 'MODEL_IDENTITY_MISMATCH', true);
});

test('client health: sends the token and preserves coded transport/auth/service failures', async () => {
  const { AbsaClient } = await load('reviews/absa/absa-client.js');
  const { E1_MODEL } = await load('reviews/absa/absa.contract.js');
  const token = 'health-token-'.repeat(3);
  const client = fetchImpl => new AbsaClient({ serviceUrl: 'http://svc', token, timeoutMs: 50, model: E1_MODEL, fetchImpl });
  const body = { status: 'ok', model: modelBlock() };
  const health = await client(async (url, init) => {
    assert.equal(url, 'http://svc/health'); assert.equal(init.method, 'GET');
    assert.equal(init.headers['X-ABSA-Token'], token); assert.equal(init.body, undefined);
    return new Response(JSON.stringify(body), { status: 200 });
  }).health();
  assert.deepEqual(health, body);
  const expectCode = async (fetchImpl, code, retryable) => {
    await assert.rejects(client(fetchImpl).health(), e => e.code === code && e.retryable === retryable && !e.message.includes(token));
  };
  await expectCode(async () => { throw new TypeError('fetch failed'); }, 'SERVICE_UNAVAILABLE', true);
  await expectCode((url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))), 'SERVICE_TIMEOUT', true);
  for (const [status, code, retryable] of [[401, 'SERVICE_UNAUTHORIZED', true], [400, 'SERVICE_REJECTED_REQUEST', false], [503, 'SERVICE_ERROR', true]]) {
    await expectCode(async () => new Response(JSON.stringify({ error: { code: 'HEALTH_FAILED', message: token } }), { status }), code, retryable);
  }
});

test('client: response headers do not end the timeout while a real HTTP body is stalled', {timeout: 5000}, async () => {
  const {createServer} = require('node:http'), {once} = require('node:events');
  const {AbsaClient} = await load('reviews/absa/absa-client.js');
  const {E1_MODEL} = await load('reviews/absa/absa.contract.js');
  let requests = 0;
  const server = createServer((_req, res) => { requests++; res.writeHead(200, {'Content-Type': 'application/json'}); res.write('{"model":'); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const client = new AbsaClient({serviceUrl: `http://127.0.0.1:${server.address().port}`, token: 'test-body-deadline-'.repeat(2), timeoutMs: 100, model: E1_MODEL});
  try {
    for (const invoke of [() => client.health(), () => client.predict([{id: 'r1', text: 'Tóc đẹp'}])]) {
      await assert.rejects(invoke(), e => e.code === 'SERVICE_TIMEOUT' && e.retryable === true);
    }
    assert.equal(requests, 2, 'both responses sent headers and an incomplete JSON body');
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test('status: healthy HTTP is ready only for the full configured model identity', async () => {
  const {health} = require('../../tools/absa/status.cjs');
  const {E1_MODEL} = await load('reviews/absa/absa.contract.js');
  const env = {ABSA_SERVICE_URL: 'http://status-only', ABSA_SERVICE_TOKEN: 'status-test-token-'.repeat(2)};
  for (const [override, expectedStatus] of [[{}, 'ready'], [{id:'phobert-beauty-e1'}, 'incompatible'],
    [{checkpoint_sha256: SHA.slice(0,12)}, 'incompatible'], [{taxonomy_version:'other'}, 'incompatible'], [{preprocessing_version:'other'}, 'incompatible']]) {
    const result = await health(E1_MODEL, {env, fetchImpl: async (_url, init) => {
      assert.equal(init.headers['X-ABSA-Token'], env.ABSA_SERVICE_TOKEN);
      return new Response(JSON.stringify({status:'ok',model:modelBlock(override)}), {status:200});
    }});
    assert.equal(result.status, expectedStatus); assert.equal(result.expected_checkpoint, SHA);
    assert.ok(!JSON.stringify(result).includes(env.ABSA_SERVICE_TOKEN));
  }
});

function fakeStore(claims, texts) {
  const calls = { completed: [], failed: [] };
  return { calls, store: {
    isReady: async () => true,
    claim: async () => claims.splice(0),
    loadTexts: async ids => new Map(ids.map(id => [id, texts[id] ?? null])),
    complete: async (claim, item, sha) => { calls.completed.push({ claim, item, sha }); return claim.lost !== true; },
    fail: async (claim, code, detail, retryable, max, delay) => { calls.failed.push({ claim, code, retryable, delay }); return true; },
  } };
}
async function worker(store, predict) {
  const { AbsaWorker } = await load('reviews/absa/absa.worker.js');
  const w = new AbsaWorker(store);
  w.config = { ...w.config, batchSize: 16, leaseMs: 180000, maxAttempts: 5 };
  w.client = { predict };
  return w;
}

test('worker: completes predictions, stores the text hash, never sends rating-only reviews', async () => {
  const claims = [{ id: 'j1', reviewId: 'r1', attempts: 1 }, { id: 'j2', reviewId: 'r2', attempts: 1 }];
  const { calls, store } = fakeStore(claims, { r1: 'Màu đẹp nhưng chờ lâu', r2: '   ' });
  let sent;
  const w = await worker(store, async rows => { sent = rows; return [{ ...okItem('r1'), nTokens: 9, status: 'ok' }].map(i => ({ id: i.id, status: 'ok', labels: i.labels, probabilities: i.probabilities, nTokens: 9, truncated: false })); });
  const result = await w.runBatch();
  assert.deepEqual(sent, [{ id: 'r1', text: 'Màu đẹp nhưng chờ lâu' }]);
  assert.deepEqual({ claimed: result.claimed, completed: result.completed, failed: result.failed }, { claimed: 2, completed: 1, failed: 1 });
  assert.equal(calls.completed[0].sha, require('node:crypto').createHash('sha256').update('Màu đẹp nhưng chờ lâu').digest('hex'));
  assert.deepEqual(calls.failed.map(f => [f.code, f.retryable]), [['NO_TEXT', false]]);
});

test('worker: service outage fails the whole batch as retryable with exponential backoff; nothing is completed', async () => {
  const { AbsaServiceError } = await load('reviews/absa/absa.contract.js');
  const { backoffMs } = await load('reviews/absa/absa.worker.js');
  const claims = [{ id: 'j1', reviewId: 'r1', attempts: 1 }, { id: 'j2', reviewId: 'r2', attempts: 3 }];
  const { calls, store } = fakeStore(claims, { r1: 'a', r2: 'b' });
  const w = await worker(store, async () => { throw new AbsaServiceError('SERVICE_UNAVAILABLE', true); });
  const result = await w.runBatch();
  assert.equal(result.serviceError, 'SERVICE_UNAVAILABLE'); assert.equal(calls.completed.length, 0);
  assert.deepEqual(calls.failed.map(f => [f.code, f.retryable, f.delay]), [['SERVICE_UNAVAILABLE', true, 30000], ['SERVICE_UNAVAILABLE', true, 120000]]);
  assert.equal(backoffMs(20), 30 * 60000);
});

test('worker: deterministic item errors are terminal, transient ones retry, lost leases are counted not overwritten', async () => {
  const claims = [{ id: 'j1', reviewId: 'r1', attempts: 1 }, { id: 'j2', reviewId: 'r2', attempts: 1 }, { id: 'j3', reviewId: 'r3', attempts: 2, lost: true }];
  const { calls, store } = fakeStore(claims, { r1: 'x', r2: 'y', r3: 'z' });
  const ok = id => ({ id, status: 'ok', labels: okItem(id).labels, probabilities: okItem(id).probabilities, nTokens: 3, truncated: false });
  const w = await worker(store, async () => [{ id: 'r1', status: 'error', code: 'SEGMENTATION_EMPTY' }, { id: 'r2', status: 'error', code: 'SOMETHING_TRANSIENT' }, ok('r3')]);
  const result = await w.runBatch();
  assert.deepEqual(calls.failed.map(f => [f.code, f.retryable]), [['SEGMENTATION_EMPTY', false], ['SOMETHING_TRANSIENT', true]]);
  assert.equal(result.lost, 1); assert.equal(result.completed, 0);
});

test('worker: one batch at a time; disabled configuration does not start a timer', async () => {
  const { store } = fakeStore([], {});
  let release; const gate = new Promise(r => { release = r; });
  store.claim = async () => { await gate; return []; };
  const w = await worker(store, async () => []);
  const first = w.runBatch(), second = await w.runBatch();
  assert.equal(second.busy, true); release(); await first;
  const { AbsaWorker } = await load('reviews/absa/absa.worker.js');
  const previous = process.env.ABSA_WORKER_ENABLED; delete process.env.ABSA_WORKER_ENABLED;
  try { const idle = new AbsaWorker(store); assert.equal(idle.start(), false); await idle.onModuleDestroy(); }
  finally { if (previous !== undefined) process.env.ABSA_WORKER_ENABLED = previous; }
});

test('review creation: analysis is queued after commit; store failures never fail the review; rating-only is skipped', async () => {
  const { ReviewsService } = await load('reviews/reviews.service.js');
  const queued = [];
  const service = new ReviewsService({}, {}, { enqueue: async (id, source) => { queued.push([id, source]); return 'QUEUED'; } });
  assert.equal(await service.scheduleAnalysis({ id: 'a', comment: 'Tóc đẹp' }), 'QUEUED');
  assert.equal(await service.scheduleAnalysis({ id: 'b', comment: '   ' }), 'SKIPPED');
  assert.equal(await service.scheduleAnalysis({ id: 'c', comment: null }), 'SKIPPED');
  assert.deepEqual(queued, [['a', 'REVIEW_CREATED']]);
  const broken = new ReviewsService({}, {}, { enqueue: async () => { throw new Error('db down'); } });
  assert.equal(await broken.scheduleAnalysis({ id: 'd', comment: 'x' }), 'ERROR');
  assert.equal(await new ReviewsService({}, {}).scheduleAnalysis({ id: 'e', comment: 'x' }), 'SKIPPED');
});

test('owner reads: foreign or non-owner branch is rejected before any review/analysis SQL; date range is validated', async () => {
  const { AbsaReadService, dateRange } = await load('reviews/absa/absa-read.service.js');
  let rawQueries = 0;
  const store = { isReady: async () => true, model: { id: 'phobert-beauty-v2', checkpointSha256: SHA } };
  const txFor = (branch, role) => ({ branch: { findFirst: async () => branch }, userRole: { findFirst: async () => role }, $queryRaw: async () => { rawQueries++; return []; }, review: { findMany: async () => { rawQueries++; return []; } } });
  const reader = tx => ({ readSnapshot: async (actor, work) => work(tx, new Date()) });
  const actor = { userId: randomUUID(), sessionId: randomUUID() }, branchId = randomUUID();
  await assert.rejects(new AbsaReadService(reader(txFor(null, null)), store).summary(actor, { branchId }), e => e.getStatus() === 404);
  await assert.rejects(new AbsaReadService(reader(txFor({ businessId: randomUUID() }, null)), store).list(actor, { branchId, page: 1, limit: 10 }), e => e.getStatus() === 403);
  assert.equal(rawQueries, 0);
  const range = dateRange('2026-10-01', '2026-10-31');
  assert.equal(range.start.toISOString(), '2026-09-30T17:00:00.000Z'); assert.equal(range.end.toISOString(), '2026-10-31T17:00:00.000Z');
  assert.throws(() => dateRange('2026-10-31', '2026-10-01'), e => e.getStatus() === 400);
});
