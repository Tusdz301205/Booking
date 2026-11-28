const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, teardown = () => {}, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T068 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [], observed = {}; let heldPath = null, arrived = () => {}, held;
  const h = harness({ entry: 'src/api/promotions.ts', also: ['src/api/promotions.ts', 'src/api/catalogDetail.ts'], base, clock: false, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit'); assert.ok(init.signal instanceof AbortSignal); for (const key of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(key), false);
    const u = new URL(url), route = u.pathname.replace('/api/v1', ''), hold = route === heldPath; if (hold) heldPath = null; const response = await fetch(url, init), body = await response.text(); requests.push({ path: route, query: u.search, status: response.status, method: 'GET', bearer: false, actualBufferedBodyHeld: hold }); if (hold) { arrived(); await held; } return new Response(body, { status: response.status, headers: response.headers });
  } }); teardown = h.dispose;
  const api = h.modules['src/api/promotions.ts'].promotionsApi, catalog = h.modules['src/api/catalogDetail.ts'].catalogDetailApi, options = () => ({ signal: new AbortController().signal });
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const arm = route => { heldPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const branch = await catalog.branch(fixture.branchId, options()), service = await catalog.service(fixture.services[0].id, options()), combo = await catalog.combo(fixture.combo.id, options()), pages = [];
  for (const primary of [branch, service, combo]) {
    const page = await api.list(primary, {}, options()); assert.equal(page.pricing, 'CANDIDATES_ONLY'); assert.equal(page.page, 1); assert.equal(page.limit, 20); assert.ok(page.items.length > 0); const program = page.items.find(row => row.id === fixture.promotion.id); assert.ok(program, 'Retained current positive synthetic program required'); assert.equal(program.businessId, primary.business.id); assert.ok(program.branchId === null || program.branchId === primary.branch.id); assert.equal(program.autoApply, true); assert.equal(program.targetMode, 'SELECTED'); assert.ok(program.startsAt <= page.serverNow && page.serverNow < program.endsAt); assert.equal(program.type, 'PERCENT'); assert.equal(program.value, '10.00'); assert.ok(program.serviceTargets.some(target => target.id === service.service.id)); assert.equal(program.comboTargets.length, 0); assert.ok(Object.isFrozen(page) && Object.isFrozen(program.serviceTargets[0])); for (const key of ['discountAmount', 'priceFinal', 'active', 'description', 'stackingAllowed', 'audience', 'totalQuantity']) assert.equal(key in program, false); pages.push(page); observed[primary.kind + 'Candidates'] = page.total;
  }
  observed.programId = fixture.promotion.id; observed.value = pages[0].items.find(row => row.id === fixture.promotion.id).value;
  pass('Actual current Branch/Service/Combo public pages retain the live selected-Service promotion as a server-clock-valid candidate, including its Combo-member alternative, without inventing an applied discount');

  const beforePage = requests.length, past = await api.list(service, { page: 100000, limit: 1 }, options()); assert.equal(past.items.length, 0); assert.equal(past.total, pages[1].total); assert.equal(past.page, 100000); assert.equal(past.pricing, 'CANDIDATES_ONLY'); assert.equal(requests.length, beforePage + 1); assert.equal(requests.at(-1).query, '?page=100000&limit=1');
  pass('Explicit bounded past-last page preserves the real positive total/server clock and makes exactly one read, without automatically walking candidates');

  const staff = await catalog.staff(fixture.staff[0].id, options()), beforeInvalid = requests.length;
  await assert.rejects(api.list(staff, {}, options()), e => e.status === 400); for (const query of [{ search: 'TEST' }, { branchId: fixture.branchId }, { autoApply: true }, { page: 0 }, { limit: 101 }]) await assert.rejects(api.list(branch, query, options()), e => e.status === 400); assert.equal(requests.length, beforeInvalid);
  pass('Actual public Staff proof is inapplicable and legacy/manage/unbounded filters fail before any Promotion dispatch');

  const privateBranch = { ...branch, branch: { ...branch.branch, id: fixture.privateBranch.id } }, privateService = { ...service, service: { ...service.service, id: fixture.privateService.id } }, missingCombo = { ...combo, combo: { ...combo.combo, id: randomUUID() } };
  const beforePrivate = requests.length; for (const proof of [privateBranch, privateService, missingCombo]) await assert.rejects(api.list(proof, {}, options()), e => e.status === 404); assert.equal(requests.length, beforePrivate + 3); assert.ok(requests.slice(beforePrivate).every(r => r.status === 404));
  pass('Actual unapproved Branch/Service and missing Combo Promotion routes stay404 for crafted negative identity inputs rather than exposing private programs or false-empty success');

  const mutable = { ...service, service: { ...service.service } }, gotService = arm('/promotions/service/' + service.service.id), work = api.list(mutable, {}, options()); await gotService; mutable.service.id = fixture.services[1].id; release(); const heldResult = await work; assert.ok(heldResult.items.some(row => row.id === fixture.promotion.id && row.serviceTargets.some(target => target.id === service.service.id))); assert.ok(heldResult.items.every(row => row.serviceTargets.every(target => target.id === service.service.id))); assert.equal(requests.at(-1).path, '/promotions/service/' + service.service.id);
  pass('A genuinely buffered response remains validated against its captured original Service identity even if the caller mutates the primary container while awaiting it');

  const different = await catalog.service(fixture.services[1].id, options()), other = await api.list(different, {}, options()); assert.equal(other.items.some(row => row.id === fixture.promotion.id), false); assert.ok(other.items.every(row => row.serviceTargets.every(target => target.id === different.service.id))); observed.otherServiceCandidates = other.total;
  pass('A different actual Service receives its own server-scoped candidate page and cannot inherit the selected-Service program from a previous request');
  teardown();
  const evidence = { task: 'P06-T068', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual proof-bound public Promotion DTO/API over dedicated NEW anonymous HTTP/PostgreSQL and readonly retained TEST ONLY current programs', observed, results, requests,
    limits: ['Candidate read contract only; originalBranchPromotions UI/server-price-preview/effective discount/parent004/Booking/Root/native/fullHUIT remain pending.', 'Actual positive program is PERCENT10.00/SELECTED Service; ALL/FIXED/maxmoney/100targets/malformed/order/interval boundaries/error/RetryAfter cases additionally proven offline.', 'Private-route negatives deliberately craft otherwise structured identity inputs with known unapproved/missing IDs; they are not claimed as valid server-returned public primaries.', 'Captured request scope is preserved; this adapter alone does not establish UI lifetime/current-view authority, which belongs to the resource/controller consumer.', 'No Backend/schema/migration/OLD/Web/privateCustomer/fixture writes/newdeps/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-promotions-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true; process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length, observed }) + '\n');
})().catch(error => { release(); teardown(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
