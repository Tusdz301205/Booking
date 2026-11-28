const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { load } = require('./source-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T077 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8')), requests = [], results = [];
  let holdNext = false, held, arrived;
  const transport = async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false);
    const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), hold = holdNext && route === '/bookings/self-booking-policy';
    if (route === '/bookings/self-booking-policy') { assert.equal(init.method, 'GET'); assert.equal(init.body, undefined); assert.deepEqual([...parsed.searchParams.keys()], ['branchId']); }
    if (hold) holdNext = false;
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }), body = await response.text();
    requests.push({ path: route, query: parsed.search, method: init.method ?? 'GET', status: response.status, bearer: init.headers.has('Authorization'), actualBufferedBodyHeld: hold });
    if (hold) { arrived(); await held; }
    return new Response(body, { status: response.status, headers: response.headers });
  };
  const h = load('src/api/selfBookingPolicy.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/catalog.ts'], mocks: { '../config/api': { API_BASE_URL: base } }, globals: { Error, fetch: transport } });
  const api = h.entry.selfBookingPolicyApi, client = h.modules['src/api/client.ts'], auth = h.modules['src/api/auth.ts'].authApi;
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const account = async tag => {
    const email = 'test-only-policy-' + tag + '-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID();
    await auth.register('TEST ONLY Policy ' + tag, email, password);
    const session = await auth.loadContext(await auth.login(email, password)); client.replaceApiSession(session); return session;
  };
  const arm = () => { holdNext = true; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const initial = { branchId: fixture.branchId, businessId: fixture.businessId };
  await assert.rejects(api.get(initial), error => error.status === 403); await assert.rejects(api.get({ ...initial, customerId: randomUUID() }), error => error.status === 400); assert.equal(requests.length, 0);
  await assert.rejects(client.publicRequest('/bookings/self-booking-policy?branchId=' + initial.branchId, { method: 'GET' }), error => error.status === 401); assert.equal(requests.length, 1);
  pass('Guest and invalid scope never dispatch through Mobile adapter; a separate actual anonymous request is rejected401 by the protected endpoint');

  const a = await account('A'), primary = await h.modules['src/api/catalog.ts'].catalogApi.branch(fixture.branchId), input = { branchId: primary.id, businessId: primary.businessId };
  let count = requests.length; const normal = await api.get(input); assert.equal(requests.length, count + 1);
  assert.equal(normal.businessId, primary.businessId); assert.equal(normal.branchId, primary.id); assert.equal(normal.windowDays, 90); assert.equal(normal.score, 0);
  assert.equal(normal.lateCancellations, 0); assert.equal(normal.noShows, 0); assert.equal(normal.warningLevel, 'NORMAL'); assert.equal(normal.acknowledgmentRequired, false); assert.equal(normal.selfBookingAllowed, true); assert.equal(normal.restriction, null);
  assert.equal(Object.isFrozen(normal), true); assert.equal('customerId' in normal, false); assert.equal('events' in normal, false);
  pass('Actual new Customer policy is one protected self GET correlated with current public Branch Business; genuine normal zero is immutable and contains no events or Customer selector');

  count = requests.length; await assert.rejects(api.get({ ...input, businessId: randomUUID() }), error => error.status === 409); assert.equal(requests.length, count + 1);
  await assert.rejects(api.get({ ...input, branchId: fixture.privateBranch.id }), error => error.status === 404); assert.equal(requests.length, count + 2);
  pass('Actual valid policy for a different expected Business is rejected409; crafted cached private Branch scope produces actual404 without default allowed policy or followup');

  const seen = arm(), old = api.get(input); await seen; const b = await account('B'), own = await api.get(input); assert.equal(own.score, 0); assert.equal(own.selfBookingAllowed, true);
  count = requests.length; release(); await assert.rejects(old, error => error.name === 'SessionChangedError'); assert.equal(requests.length, count);
  pass('A genuinely buffered successful Customer A body cannot publish after switching to real Customer B; B obtains its own normal snapshot and no old followup runs');

  client.replaceApiSession(a); const controller = new AbortController(), gotBody = arm(), pending = api.get(input, undefined, { signal: controller.signal });
  await gotBody; controller.abort(); count = requests.length; release(); await assert.rejects(pending, error => error.status === 0); assert.equal(requests.length, count);
  pass('Aborting after a successful server body is genuinely buffered prevents Mobile policy publication even when the controlled delivery port later returns that body');

  const rawRequest = async (route, init) => transport(base + route, { ...init, credentials: 'omit', headers: new Headers(init.headers) });
  const login = await rawRequest('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: env.owner.email, password: env.password, workspace: 'SALON', refreshTokenTransport: 'BODY' }) });
  assert.equal(login.status, 200); const owner = await login.json(); assert.equal(typeof owner.accessToken, 'string');
  const denied = await rawRequest('/bookings/self-booking-policy?branchId=' + input.branchId, { method: 'GET', headers: { Authorization: 'Bearer ' + owner.accessToken } }); assert.equal(denied.status, 403);
  const logout = await rawRequest('/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + owner.accessToken, 'Content-Type': 'application/json', 'X-Logout-Session-Id': owner.sessionId }, body: JSON.stringify({ refreshToken: owner.refreshToken, refreshTokenTransport: 'BODY' }) }); assert.equal(logout.status, 200);
  pass('Separate actual SALON Owner token is rejected403 by Customer policy endpoint; its test-created session is logged out, without changing application or policy data');

  for (const session of [a, b]) { client.replaceApiSession(session); await auth.logout(session); client.clearApiSession(); }
  count = requests.length; await assert.rejects(api.get(input), error => error.status === 403); assert.equal(requests.length, count);
  pass('Both synthetic Customer sessions are logged out through actual Auth API; Mobile policy read after logout performs no private dispatch');

  const evidence = { task: 'P06-T077', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual minimal selfBookingPolicy Mobile DTO/API/Auth over dedicated NEW preview HTTP/PostgreSQL; two real synthetic Customers, current public Branch proof, real buffered bodies',
    observed: { normalScore: normal.score, normalAllowed: normal.selfBookingAllowed, policyRequests: requests.filter(request => request.path === '/bookings/self-booking-policy').length, actualBufferedBodies: requests.filter(request => request.actualBufferedBodyHeld).length }, results, requests,
    limits: ['Actual positive policy is normal0 only; warning/acknowledgment/storedactive/inactive consistency proven offline and prior Backend actualPG policy-reader test, not newly seeded violations/restrictions in preview.',
      'Two normal Customers plus held-response session fence do not independently prove isolation of distinct positive violation histories; that separate Backend acceptance remains recorded in its policy-reader evidence.',
      'Buffered bodies are actual successful server results; delivery and account-switch/abort timing controlled at the source API port, not mounted Native reconciliation.',
      'No serverNow/TTL in DTO, no policy activation/waiver/expiry inferred, snapshot is not create authority; originalBooking selection/command/UI/Root/native/fullHUIT remain pending.',
      'Auth-only synthetic accounts/sessions created and sessions logged out; no Booking/violation/restriction/catalog/Backend/schema/migration/OLD/Web/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-self-booking-policy-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(error => { release(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
