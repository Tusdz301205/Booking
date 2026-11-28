const {test} = require('node:test');
const assert = require('node:assert/strict');
const {harness, envelope, tokens, context, settle, observe} = require('../backend/web-auth-harness.cjs');

function clock() {
  let next = 0;
  const active = new Map();
  return {active, setTimeout(fn, ms) {const id = ++next; active.set(id, {fn, ms}); return id;}, clearTimeout(id) {active.delete(id);}, expire() {const [id, timer] = active.entries().next().value; active.delete(id); timer.fn();}};
}

test('Default API deadline aborts hung fetch without clearing the session or replaying a mutation', async () => {
  const timers = clock(), h = harness({timers}), session = envelope(); h.setSession(session);
  const pending = observe(h.api.request('/wallet/topups', {method: 'POST', body: '{"amountVnd":"100000"}', headers: {'Idempotency-Key': 'TEST-only-stable'}}));
  assert.equal([...timers.active.values()][0].ms, 30000);
  assert.equal(h.calls[0].config.signal.aborted, false);
  timers.expire();
  assert.equal((await pending).error.code, 'REQUEST_TIMEOUT');
  assert.equal(h.calls[0].config.signal.aborted, true);
  assert.equal(h.calls.length, 1);
  assert.equal(h.store.getState().user.id, session.user.id);
  assert.equal(h.calls[0].config.headers.get('Idempotency-Key'), 'TEST-only-stable');
  assert.equal(timers.active.size, 0);
});

test('Deadline covers successful JSON and blob response bodies that never settle', async () => {
  for (const responseType of [undefined, 'blob']) {
    const timers = clock(), h = harness({timers});
    const pending = observe(h.api.request('/media/test/content', {responseType}));
    h.calls[0].resolve({ok: true, json: () => new Promise(() => {}), blob: () => new Promise(() => {})});
    await settle(); timers.expire();
    assert.equal((await pending).error.code, 'REQUEST_TIMEOUT');
    assert.equal(timers.active.size, 0);
  }
});

test('Public API aborts hung discovery and body reads without refreshing Owner credentials', async () => {
  for (const responseArrived of [false, true]) {
    const timers = clock(), h = harness({timers}), session = envelope(); h.setSession(session);
    const pending = observe(h.api.publicCatalogApi.businesses());
    if (responseArrived) {h.calls[0].resolve({ok: true, json: () => new Promise(() => {})}); await settle();}
    timers.expire();
    assert.equal((await pending).error.code, 'REQUEST_TIMEOUT');
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].config.credentials, 'omit');
    assert.equal(h.store.getState().accessToken, session.accessToken);
  }
});

test('Timed out login releases the cookie queue and fences late credential bodies', async () => {
  const timers = clock(), h = harness({timers}), session = envelope();
  const first = observe(h.api.authApi.login('test@example.invalid', 'TEST password'));
  await settle();
  const second = observe(h.api.authApi.login('other@example.invalid', 'TEST password'));
  assert.equal(h.calls.length, 1);
  timers.expire();
  assert.equal((await first).error.code, 'REQUEST_TIMEOUT');
  await settle();
  assert.equal(h.calls.length, 2);
  h.reply(1, 200, tokens(session)); await settle();
  h.reply(2, 200, context(session));
  assert.equal((await second).value.user.id, session.user.id);
  h.reply(0, 200, tokens(envelope())); await settle();
  const logout = observe(h.api.authApi.logout()); await settle();
  assert.equal(h.calls[3].config.headers['X-Logout-Session-Id'], session.sessionId);
  h.reply(3, 200, {success: true}); await logout;
  assert.equal(timers.active.size, 0);
});

test('Caller cancellation aborts transport, clears timers and preserves unrelated session state', async () => {
  const timers = clock(), h = harness({timers}), controller = new AbortController();
  const pending = observe(h.api.request('/notifications', {signal: controller.signal}));
  controller.abort();
  assert.equal((await pending).error.name, 'AbortError');
  assert.equal(h.calls[0].config.signal.aborted, true);
  assert.equal(timers.active.size, 0);
  const cancelled = await observe(h.api.request('/notifications', {signal: controller.signal}));
  assert.equal(cancelled.error.code, 'REQUEST_ABORTED');
  assert.equal(h.calls.length, 1);
});

test('Fast API responses keep status handling and release their deadline timer', async () => {
  const timers = clock(), h = harness({timers});
  const success = observe(h.api.request('/notifications')); h.reply(0, 200, {ok: true});
  assert.equal((await success).value.ok, true); assert.equal(timers.active.size, 0);
  const failure = observe(h.api.request('/notifications')); h.reply(1, 409, {message: 'TEST conflict'});
  assert.equal((await failure).error.status, 409); assert.equal(timers.active.size, 0);
});
