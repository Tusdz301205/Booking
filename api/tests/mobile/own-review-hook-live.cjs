const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { setup, settle } = require('./own-review-hook-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1'; let complete = false, cleanup = async () => {};
process.once('beforeExit', () => { if (!complete) { process.stderr.write('Incomplete P06-T117 review hook HTTP acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')), f = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a')); assert.equal(f.branchId, env.branchId);
  const requests = [], results = [], books = [], sessions = []; let h, ownerTokens, hold;
  h = setup({ guest: true, clock: false, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), method = init.method ?? 'GET', owner = h.client.getApiSession(); assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false);
    const response = await fetch(url, init), body = await response.text(), raw = JSON.parse(body); requests.push({ path: route, method, status: response.status, purpose: 'customer', bearer: init.headers.has('Authorization') });
    if (route === '/bookings' && method === 'POST' && response.status === 201) books.push({ id: raw.id, owner });
    const gate = hold && route.startsWith('/reviews/booking/') && method === 'GET' ? hold : null; if (gate) { hold = null; gate.ready({ status: response.status }); await gate.release; }
    return new Response(body, { status: response.status, headers: response.headers });
  } });
  h.props.enabled = false;
  async function ownerRequest(route, method = 'GET', body) {
    const response = await fetch(base + route, { method, credentials: 'omit', headers: { ...(ownerTokens ? { Authorization: 'Bearer ' + ownerTokens.accessToken } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); requests.push({ path: route, method, status: response.status, purpose: 'owner-fixture', bearer: Boolean(ownerTokens) }); const raw = await response.text(); if (!response.ok) throw Error('TEST ONLY Owner request failed ' + route + ' ' + response.status); return JSON.parse(raw);
  }
  cleanup = async () => { const failures = [];
    for (const row of books) try { h.client.replaceApiSession(row.owner); const current = await h.bookingApi.detail(row.id); if (['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(current.status)) await ownerRequest('/bookings/' + row.id + '/status', 'PATCH', { expectedVersion: current.version, status: 'CANCELLED', reason: 'TEST ONLY scoped Owner command fixture cleanup within Customer cutoff' }); else assert.ok(['COMPLETED', 'CANCELLED', 'EXPIRED', 'REJECTED'].includes(current.status)); } catch (error) { failures.push(error); }
    for (const tokens of sessions) try { await h.auth.logout(tokens); } catch (error) { failures.push(error); }
    if (ownerTokens) try { await ownerRequest('/auth/logout', 'POST', { refreshToken: ownerTokens.refreshToken, refreshTokenTransport: 'BODY' }); } catch (error) { failures.push(error); }
    h.client.clearApiSession(); if (failures.length) throw new AggregateError(failures, 'Review command cleanup failed');
  };
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  async function account(tag) { const email = 'test-review-hook-' + tag + '-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID(); await h.auth.register('TEST ONLY Review Hook ' + tag, email, password); const receipt = await h.auth.login(email, password); sessions.push(receipt.tokens); const owner = await h.auth.loadContext(receipt); h.client.replaceApiSession(owner); return owner; }
  ownerTokens = await ownerRequest('/auth/login', 'POST', { email: env.owner.email, password: env.password, workspace: 'SALON', refreshTokenTransport: 'BODY' });
  const auditPath = path.join(root, '.local/mvp48/own-review-hook-owner-sessions-117.json'), audit = fs.existsSync(auditPath) ? JSON.parse(fs.readFileSync(auditPath, 'utf8')) : { sessionIds: [] };
  fs.writeFileSync(auditPath, JSON.stringify({ sessionIds: [...new Set([...audit.sessionIds, ownerTokens.sessionId])] }) + '\n');
  const ownerContext = await ownerRequest('/auth/context?workspace=SALON'); assert.equal(ownerContext.user.id, env.owner.id); assert.ok(ownerContext.scopes.some(scope => scope.role === 'BUSINESS_OWNER' && scope.businessId === env.businessId));
  const a = await account('A'), policy = await h.client.publicRequest('/branches/' + f.branchId + '/booking-policy'), date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), selections = [{ comboId: f.combo.id, quantity: 1, staffId: f.staff[0].id }];
  async function completedBooking() {
    const slots = await h.client.publicRequest('/bookings/available-slots', { method: 'POST', body: JSON.stringify({ branchId: f.branchId, date, selections }) });
    const slot = slots.slots.find(row => Date.parse(row.start) > Date.now() + 20000 && Date.parse(row.start) <= Date.now() + policy.policy.earlyCheckInMinutes * 60000); assert.ok(slot, 'Actual available slot required within unchanged check-in policy');
    const created = await h.create.submit(h.create.prepare({ branchId: f.branchId, selections, startAt: slot.start, contact: { name: 'TEST ONLY Command Contact', phone: '0000000000' } })); let current = await h.bookingApi.detail(created.id); assert.equal(current.status, 'PENDING'); assert.equal((await h.reads.booking(current)).eligible, false);
    await ownerRequest('/bookings/' + current.id, 'PUT', { action: 'confirm', expectedVersion: current.version }); current = await h.bookingApi.detail(current.id); assert.equal(current.status, 'CONFIRMED');
    await ownerRequest('/bookings/' + current.id + '/checkin', 'POST', { expectedVersion: current.version }); current = await h.bookingApi.detail(current.id); assert.equal(current.status, 'CHECKED_IN');
    await ownerRequest('/bookings/' + current.id + '/status', 'PATCH', { status: 'COMPLETED', expectedVersion: current.version, reason: 'TEST ONLY explicit scoped Owner review command fixture completion' }); current = await h.bookingApi.detail(current.id); assert.equal(current.status, 'COMPLETED'); assert.equal(current.version, 3); assert.equal(current.totalEstimatedAmount, '150.00'); assert.equal(current.items.length, 2); assert.equal((await h.reads.booking(current)).eligible, true); return current;
  }
  const current = await completedBooking(); h.props.source = { booking: current, isCurrent: h.source.isCurrent }; h.props.enabled = true;
  const until = async predicate => { const end = Date.now() + 12000; for (;;) { const view = h.frame(); if (predicate(view)) return view; if (Date.now() > end) throw Error('Actual review hook readiness timed out: ' + view.phase + '/' + view.error?.status); await new Promise(resolve => setTimeout(resolve, 15)); } };
  let view = await until(value => value.phase === 'READY'); assert.equal(view.data.eligible, true); assert.equal(view.data.review, null); assert.equal(view.isCurrent(view.data), true); assert.equal('contact' in view.data, false);
  const before = requests.length, old = view, reload = view.reload(), duplicate = view.reload(); assert.equal(old.isCurrent(old.data), false); await Promise.all([reload, duplicate]); view = await until(value => value.phase === 'READY'); assert.equal(requests.length, before + 1);
  pass('Actual current Customer source hook over one real Owner-completed Combo150/two purchased units; eligible receipt/private GET exact membership and overlapping reload singleflight');
  const body = { rating: 4, comment: 'TEST ONLY current review hook fixture', itemRatings: current.items.map((unit, index) => ({ bookingServiceId: unit.id, rating: index + 4, comment: 'TEST ONLY hook unit ' + index })) }, saved = await h.command.submit(h.command.prepare(current, body));
  const prior = view; await view.reload(); view = await until(value => value.phase === 'READY'); assert.equal(prior.isCurrent(prior.data), false); assert.equal(view.data.eligible, false); assert.equal(view.data.review.id, saved.id); assert.equal(view.data.review.rating, saved.rating); assert.equal(view.data.review.comment, saved.comment); assert.deepEqual(JSON.parse(JSON.stringify(view.data.review.itemRatings.map(unit => [unit.bookingServiceId, unit.rating, unit.comment]))), JSON.parse(JSON.stringify(body.itemRatings.map(unit => [unit.bookingServiceId, unit.rating, unit.comment]))));
  pass('Actual immutable command fixture creates review; explicit hook reload obtains persisted exact per-unit values and revokes previous eligibility receipt without optimistic review/UNKNOWN settlement');
  async function held(change, after, disposed = false) {
    let ready, release, timer; const observed = new Promise(resolve => { ready = resolve; }), gate = new Promise(resolve => { release = resolve; }); hold = { ready, release: gate }; const live = view, result = live.reload().then(() => ({ settled: true }), error => ({ error }));
    try {
      const response = await Promise.race([observed, result.then(() => { throw Error('Review hook settled before held response'); }), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Actual review hook response not seen in30s')), 30000); })]); assert.equal(response.status, 200); change(); assert.equal(live.isCurrent(live.data), false); release(); await result; await settle(); await after();
    } finally { clearTimeout(timer); release(); await result; hold = null; }
    if (!disposed) view = await until(value => value.phase === 'READY');
  }
  await held(() => h.revokeParent(), async () => { assert.equal(h.frame().phase, 'SUSPENDED'); h.restoreParent(); }); assert.equal(view.data.review.id, saved.id);
  await held(() => h.emit('background'), async () => { assert.equal(h.frame().data, undefined); h.emit('active'); }); assert.equal(view.data.review.id, saved.id);
  pass('Held actual200 reads discarded after parent source callback revocation and Native background; fresh foreground proof rereads exact persisted review, no late error/receipt revival');
  await account('B'); const masked = h.frame(); assert.equal(masked.data, undefined); const foreign = await until(value => value.phase === 'ERROR'); assert.equal(foreign.error.status, 404); assert.equal(foreign.data, undefined); h.client.replaceApiSession(a); view = await until(value => value.phase === 'READY');
  await held(() => h.h.dispose(), async () => { assert.equal(h.listeners.size, 0); assert.equal(h.h.late, 0); }, true); const count = requests.length; await view.reload(); assert.equal(requests.length, count);
  await cleanup(); cleanup = async () => {};
  assert.equal(h.listeners.size, 0); assert.equal(h.h.late, 0);
  pass('Actual second Customer404 masks prior review immediately; held actual200 after unmount discarded with zero listeners/late updates; terminal Booking/review/history retained and all Customer/Owner sessions logout');
  const evidence = { task: 'P06-T117', status: 'PASS', createdAt: new Date().toISOString(), scope: 'One-file current private owned review hook over actual HTTP/PostgreSQL', observed: { customers: sessions.length, bookings: books.length, completedBookings: 1, estimatedAmount: current.totalEstimatedAmount, purchasedUnits: current.items.length, persistedReviews: 1, persistedUnitRatings: saved.itemRatings.length, heldActual200Discarded: 3, customerSessionsLoggedOut: sessions.length, ownerSessionsLoggedOut: 1, finalListeners: h.listeners.size, lateUpdates: h.h.late }, results, requests, limits: ['Actual source hook through controlled React/Native host; no emulator/device/rendered original Sheet claim. Three held200s cover parent proof/Native background/unmount; old429/sessionexpiry/15s/cooldown boundaries tested offline.', 'Existing real Owner fixture transitions and immutable review command create TEST ONLY persisted data. Parent proof and exact review receipt do not authorize commands or settle UNKNOWN delivery.', 'No shared review controller/originalSheet/parent010/Root/native/fullHUIT/P7/P8 claim. No Backend/Web/OLD/schema/migration/dependency/emulatorADBMetro/pushPR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/own-review-hook-http-result.json'), JSON.stringify(evidence, null, 2)); complete = true; process.stdout.write(JSON.stringify({ task: evidence.task, scenarios: results.length, requests: requests.length, observed: evidence.observed }));
})().catch(async error => { try { await cleanup(); } catch (failure) { process.stderr.write('TEST ONLY cleanup failure: ' + failure.message + '\n'); } complete = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
