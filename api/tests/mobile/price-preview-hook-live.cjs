const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, teardown = () => {}, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T071 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [], observed = {}, listeners = new Set(); let holdNext = false, arrived = () => {}, held;
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } }, emit = state => { app.currentState = state; for (const listener of [...listeners]) listener(state); };
  const h = harness({ entry: 'src/hooks/usePricePreview.ts', also: ['src/api/catalogDetail.ts', 'src/api/serviceVariants.ts'], base, clock: false, mocks: { 'react-native': { AppState: app } }, transport: async (url, init) => {
    const u = new URL(url), route = u.pathname.replace('/api/v1', ''); assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', route === '/bookings/preview-price' ? 'POST' : 'GET'); assert.equal(init.credentials, 'omit'); assert.ok(init.signal instanceof AbortSignal); for (const key of ['Authorization', 'Cookie', 'Proxy-Authorization', 'Idempotency-Key']) assert.equal(init.headers.has(key), false);
    const hold = route === '/bookings/preview-price' && holdNext; if (hold) holdNext = false;
    const response = await fetch(url, init), body = await response.text(); requests.push({ path: route, query: u.search, status: response.status, method: init.method ?? 'GET', bearer: false, actualBufferedBodyHeld: hold }); if (hold) { arrived(); await held; } return new Response(body, { status: response.status, headers: response.headers });
  } }); teardown = h.dispose;
  const catalog = h.modules['src/api/catalogDetail.ts'].catalogDetailApi, variants = h.modules['src/api/serviceVariants.ts'].serviceVariantsApi, options = () => ({ signal: new AbortController().signal });
  const service = await catalog.service(fixture.services[0].id, options()), combo = await catalog.combo(fixture.combo.id, options()), page = await variants.list(service.service.id, { limit: 20 }, options()), variant = page.items.find(row => row.id === fixture.variants[0].id); assert.ok(variant);
  const serviceInput = { branchId: service.branch.id, selections: [{ serviceId: service.service.id, quantity: 1 }] }, comboInput = { branchId: combo.branch.id, selections: [{ comboId: combo.combo.id, quantity: 1 }] };
  let input = serviceInput, proof = service, enabled = true;
  const render = () => h.render(input, proof, enabled), pause = () => new Promise(resolve => setTimeout(resolve, 5)), pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  async function until(predicate) { const end = Date.now() + 20000; while (Date.now() < end) { const view = render(); h.flush(); if (predicate(view)) return view; await pause(); } throw Error('Actual price-preview resource condition timed out'); }
  async function healthy(before, final) { const view = await until(value => requests.length >= before + 1 && value.phase === 'READY'); assert.equal(requests.length, before + 1); assert.equal(requests.at(-1).status, 200); assert.equal(view.data.totalEstimatedAmount, final); assert.equal(view.loading, false); return view; }
  const arm = () => { holdNext = true; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const initial = requests.length; render(); h.flush(); h.restart(); let view = await healthy(initial, '90.00'); assert.equal(view.data.totalOriginalAmount, '100.00'); assert.equal(view.data.totalDiscountAmount, '10.00'); assert.equal(view.data.items[0].promotionId, fixture.promotion.id); assert.equal(listeners.size, 1); observed.service = view.data.totalEstimatedAmount;
  const old = view; input = { selections: [{ quantity: 1, serviceId: service.service.id }], branchId: service.branch.id }; assert.equal(render().data, view.data); h.flush(); await pause(); assert.equal(requests.length, initial + 1);
  pass('Actual current Service quote90.00/10percent is READY after one readonly POST through Strict replay; an equivalent reordered inline body preserves the same immutable quote without another read');

  const fresh = requests.length; proof = { ...service }; assert.equal(render().data, undefined); h.flush(); view = await healthy(fresh, '90.00'); await old.reload(); assert.equal(requests.length, fresh + 1);
  pass('Fresh same-ID source proof masks the captured quote before effects, revalidates exactly once and fences the old reload');

  const varied = requests.length; input = { branchId: service.branch.id, selections: [{ serviceId: service.service.id, variantId: variant.id, quantity: 2 }] }; assert.equal(render().data, undefined); h.flush(); view = await healthy(varied, '162.44'); assert.equal(view.data.totalOriginalAmount, '180.50'); assert.equal(view.data.totalDiscountAmount, '18.06'); assert.ok(view.data.items.every(row => row.variantId === variant.id)); observed.variant = view.data.totalEstimatedAmount;
  const packaged = requests.length; input = comboInput; proof = combo; assert.equal(render().data, undefined); h.flush(); view = await healthy(packaged, '150.00'); assert.equal(view.data.totalOriginalAmount, '200.00'); assert.equal(view.data.totalDiscountAmount, '50.00'); assert.ok(view.data.items.every(row => row.promotionId === undefined)); observed.combo = view.data.totalEstimatedAmount;
  pass('Changing actual Variant/quantity and Combo replaces the quote with exact162.44 and150.00 totals; Combo retail saving50.00 is not mislabeled as another10percent Promotion');

  const beforeNative = requests.length, captured = view; emit('background'); emit('active'); await captured.reload(); assert.equal(requests.length, beforeNative); assert.equal(render().data, undefined); h.flush(); view = await healthy(beforeNative, '150.00'); await captured.reload(); assert.equal(requests.length, beforeNative + 1);
  pass('Controlled rapid Native background-active events synchronously revoke the old reload before React commit and force one fresh successful server quote');

  const gotNative = arm(); const nativeReload = view.reload(); let nativeArrived = false; void gotNative.then(() => { nativeArrived = true; }); await until(() => nativeArrived); await gotNative;
  const pendingSignal = h.calls.at(-1).init.signal; emit('background'); emit('active'); assert.equal(pendingSignal.aborted, true); release(); await nativeReload;
  const beforeNativeRecovery = requests.length; view = await healthy(beforeNativeRecovery, '150.00');
  pass('Native event synchronously aborts a genuinely buffered pending quote before React commit; releasing that obsolete body cannot publish it or prevent a fresh successful read');

  enabled = false; assert.equal(render().phase, 'SUSPENDED'); h.flush(); const heldArrival = arm(); enabled = true; let seen = false; void heldArrival.then(() => { seen = true; }); await until(() => seen); await heldArrival;
  const beforeNew = requests.length; input = serviceInput; proof = service; view = await healthy(beforeNew, '90.00'); const quote = view.data, count = requests.length; release(); await pause(); assert.equal(render().data, quote); h.flush(); assert.equal(requests.length, count); assert.equal(h.late, 0);
  pass('A genuinely buffered obsolete Combo quote cannot overwrite the new Service90.00 quote after a disabled selection lifetime ends');

  input = { branchId: service.branch.id, selections: [{ serviceId: fixture.privateService.id, quantity: 1 }] }; view = await until(value => value.phase === 'ERROR'); assert.equal(view.error.status, 404); assert.equal(view.data, undefined); assert.equal(requests.at(-1).status, 404);
  const beforeInvalid = requests.length; input = { ...serviceInput, selections: [{ serviceId: service.service.id, quantity: 0 }] }; view = render(); h.flush(); assert.equal(view.error.status, 400); await view.reload(); await pause(); assert.equal(requests.length, beforeInvalid); input = undefined; assert.equal(render().phase, 'SUSPENDED'); h.flush(); input = serviceInput; proof = service; view = await healthy(beforeInvalid, '90.00');
  pass('Actual privateService404 remains unknown error; malformed quantity fails400 without I/O, no selection suspends, and restoring a valid current selection recovers90.00');

  const gotUnmount = arm(); proof = { ...service }; let unmountArrived = false; void gotUnmount.then(() => { unmountArrived = true; }); await until(() => unmountArrived); await gotUnmount; const beforeStop = requests.length, native = [...listeners][0], reload = render().reload; h.flush(); teardown(); assert.equal(listeners.size, 0); release(); native('active'); await reload(); await pause(); assert.equal(requests.length, beforeStop); assert.equal(h.late, 0);
  pass('Unmount with a real held server response removes the Native listener, cancels resource authority and blocks old events/reload/late publication');
  observed.readonlyPosts = requests.filter(row => row.method === 'POST').length;
  const evidence = { task: 'P06-T071', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual usePricePreview069/056 resource over dedicated NEW anonymous readonly HTTP/PostgreSQL with controlled Native lifecycle', observed, results, requests,
    limits: ['Hook-only; actual price presenter/original Service-Venue-Combo caller integration/parent004/Bookingcommands/Root/native/fullHUIT remain pending.', 'Native events are controlled.429/deadline/network/malformed response/invalid source/input-order races are covered offline; no throttle weakened or fixtures mutated.', 'Caller proof is a lifetime identity, not independent recipe/Staff qualification/security authority. Actual preview reserves no price/time/Staff; Booking revalidates.', 'Total discount includes Combo saving from retail. No quote expiresAt/TTL/price hold or future Promotion eligibility guarantee is invented.', 'No Backend/schema/migration/OLD/Web/privateCustomer/fixture writes/newdeps/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-price-preview-hook-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true; process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length, observed }) + '\n');
})().catch(error => { release(); teardown(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
