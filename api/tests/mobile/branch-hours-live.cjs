const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { randomUUID } = require('node:crypto'), { load } = require('./source-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [];
  const api = load('src/api/branchHours.ts', { mocks: { '../config/api': { API_BASE_URL: base } }, globals: { fetch: async (url, init) => {
    assert.ok(url.startsWith(base + '/branches/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
    for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) });
    requests.push({ path: new URL(url).pathname.replace('/api/v1', ''), method: 'GET', status: response.status, bearer: false }); return response;
  } } }).branchHoursApi;
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const weekly = await api.get(fixture.branchId, { signal: new AbortController().signal });
  assert.equal(weekly.configured, true); assert.equal(weekly.days.length, 7);
  assert.deepEqual(Array.from(weekly.days, d => d.dayOfWeek), [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(weekly.days.every(d => d.isOff === false && d.openTime === '00:00' && d.closeTime === '24:00'));
  assert.ok(Object.isFrozen(weekly) && Object.isFrozen(weekly.days) && weekly.days.every(Object.isFrozen));
  assert.equal('isOpen' in weekly, false); assert.equal('available' in weekly, false);
  pass('Actual approved HCMC Branch weekly schedule projects all seven current 00:00-24:00 days as immutable anonymous data without claiming present opening or booking availability');
  for (const id of [fixture.privateBranch.id, randomUUID()]) await assert.rejects(api.get(id), error => error.status === 404);
  assert.equal(requests.length, 3);
  pass('Actual unapproved and absent Branch schedules return404; the adapter cannot replace them with closed or unconfigured success');
  const count = requests.length;
  await assert.rejects(api.get(fixture.branchId + '/manage'), error => error.status === 400);
  assert.equal(requests.length, count);
  pass('Forged Branch route suffix is rejected locally without dispatching a private/manage endpoint');
  const evidence = { task: 'P06-T053', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual Mobile weekly-hours adapter/client over dedicated NEW anonymous HTTP/PostgreSQL; read-only retained TEST ONLY approved and unapproved Branch fixtures', results, requests,
    limits: ['No Venue UI/provider/native acceptance or present opening/dated holidays/availability inference.', 'Incomplete/off-day/invalid DTO/RetryAfter/AbortSignal-forwarding/client transport-error contract verified offline; this live fixture is a complete seven-day week.', 'No Backend/schema/model/migration/OLD/Web/Customer private data/fixture writes/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-branch-hours-http-result.json'), JSON.stringify(evidence, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
