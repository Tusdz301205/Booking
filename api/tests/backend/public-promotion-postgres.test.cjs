const {currentClientFetch}=require('./current-client.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict');
const { Client } = require('pg'), { randomUUID } = require('node:crypto'), path = require('node:path');
const { bookingFixture } = require('./booking-fixture.cjs');
const { webAdapter, mobileAdapter, web, webRequire } = require('./fixtures/public-promotion-adapters.cjs');

test('BUG-004: actual adapters and booking promotion UI against isolated Nest HTTP/PostgreSQL', { timeout: 90000 }, async t => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Run through the guarded Stage 3 driver with an isolated DB manifest');
  const url = new URL(process.env.TEST_DATABASE_URL), name = decodeURIComponent(url.pathname.slice(1));
  assert.match(name, /^beautybook_logic010_test_[a-z0-9_]+$/); assert.equal(process.env.TEST_DB_CONFIRM, name); assert.equal(process.env.DATABASE_URL, url.href);
  const sql = new Client({ connectionString: url.href }); await sql.connect();
  try {
    const row = (await sql.query("SELECT current_database() name,shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0];
    assert.equal(row.name, name); assert.equal(row.marker, 'logic010:' + process.env.TEST_DB_NONCE);
  } finally { await sql.end(); }
  require('@aws-sdk/client-s3').S3Client.prototype.send = async () => { throw Error('Cloud transport prohibited in Stage 3 tests'); };
  require('@nestjs/common').Logger.overrideLogger(false);
  const { createApp } = await import('../../dist/main.js'), { PrismaService } = await import('../../dist/prisma/prisma.service.js');
  const app = await createApp(); let browser;
  try {
    // Serve the real component on the same origin, with a tiny fixture host; API responses are never mocked.
    let browserJS = '', browserCSS = '', fixtureRecipe;
    app.use('/stage3-fixture.js', (_req, res) => res.type('application/javascript').send(browserJS));
    app.use('/stage3-fixture.css', (_req, res) => res.type('text/css').send(browserCSS));
    app.use('/stage3-fixture', (_req, res) => res.type('html').send('<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/stage3-fixture.css"><div id="root"></div><script src="/stage3-fixture.js"></script></html>'));
    await app.listen(0, '127.0.0.1'); const base = await app.getUrl(), apiBase = base + '/api/v1', db = app.get(PrismaService).client;
    const f = await bookingFixture(db, 1), foreign = await bookingFixture(db, 1), customer = await f.account('CUSTOMER');
    const requests = [], api = webAdapter(apiBase, (url, init) => { requests.push({ url: new URL(url), init }); return currentClientFetch(url, init); });
    const request = async (route, body, token = f.ownerToken, method = 'POST', headers = {}) => {
      const response = await currentClientFetch(apiBase + route, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, ...headers }, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    };
    const now = Date.now(), make = async (code, patch = {}, ownerFixture = f) => {
      const response = await request('/promotions', { businessId: ownerFixture.business.id, branchId: ownerFixture.branch.id, name: 'TEST ONLY Stage3 ' + code, code, type: 'PERCENT', value: '20', startsAt: new Date(now - 60000).toISOString(), endsAt: new Date(now + 86400000 * 10).toISOString(), active: true, autoApply: false, targets: { targetMode: 'ALL', serviceIds: [], comboIds: [] }, ...patch }, ownerFixture.ownerToken);
      assert.equal(response.status, 201, JSON.stringify(response.body)); return response.body;
    };
    const manual = await make('ST3MANUAL20'), automatic = await make('ST3AUTO10', { autoApply: true, value: '10' });
    const expired = await make('ST3EXPIRED', { startsAt: new Date(now - 86400000 * 2).toISOString(), endsAt: new Date(now - 60000).toISOString() });
    await make('ST3FUTURE', { startsAt: new Date(now + 86400000).toISOString() });
    await make('ST3INACTIVE', { active: false });
    const otherBranch = await db.branch.create({ data: { businessId: f.business.id, name: 'TEST ONLY Other branch', address: 'SYNTHETIC OTHER', districtId: f.branch.districtId, status: 'APPROVED' } });
    await make('ST3WRONGBRANCH', { branchId: otherBranch.id });
    const otherService = await db.service.create({ data: { branchId: f.branch.id, categoryId: f.service.categoryId, name: 'TEST ONLY Other service', price: '200', durationMinutes: 30 } });
    await make('ST3WRONGSERVICE', { targets: { targetMode: 'SELECTED', serviceIds: [otherService.id], comboIds: [] } });
    await make('ST3FOREIGN', {}, foreign);
    const selected = await make('ST3SELECTED', { targets: { targetMode: 'SELECTED', serviceIds: [f.service.id], comboIds: [] } });
    const fixed = await make('ST3FIXED15', { type: 'FIXED', value: '15' });
    const recipe = fixtureRecipe = { branchId: f.branch.id, selections: [{ serviceId: f.service.id, quantity: 1 }] };
    const list = (search, extra = {}) => api.promotions('service', f.service.id, { search, includeCodes: true, page: 1, limit: 6, ...extra });
    const preview = code => request('/bookings/preview-price', { ...recipe, ...(code === undefined ? {} : { promotionCode: code }) });

    await t.test('valid manual code is discovered by code/name and forwarded without credentials', async () => {
      for (const search of ['st3manual20', manual.name]) {
        const result = await list(search); assert.equal(result.total, 1); assert.equal(result.items[0].id, manual.id); assert.equal(result.items[0].autoApply, false);
        assert.equal(requests.at(-1).url.searchParams.get('includeCodes'), 'true'); assert.equal(requests.at(-1).init.credentials, 'omit');
      }
      const result = await api.promotions('branch', f.branch.id, { includeCodes: true, search: 'ST3MANUAL20' }); assert.equal(result.items[0].id, manual.id);
    });
    await t.test('omitted/false flag remains automatic-only; current automatic promotion is retained', async () => {
      for (const input of [{}, { includeCodes: false }]) {
        const result = await api.promotions('service', f.service.id, input); assert.equal(result.total, 1); assert.equal(result.items[0].id, automatic.id);
      }
      const response = await preview(); assert.equal(response.status, 200); assert.equal(response.body.totalEstimatedAmount, '90.00');
    });
    await t.test('expired, future, inactive, foreign, wrong-branch/service and unknown codes stay undiscoverable and unusable', async () => {
      for (const code of ['ST3EXPIRED', 'ST3FUTURE', 'ST3INACTIVE', 'ST3FOREIGN', 'ST3WRONGBRANCH', 'ST3WRONGSERVICE', 'ST3UNKNOWN']) {
        assert.equal((await list(code)).total, 0, code);
        const result = await preview(code); assert.equal(result.status, 400, code); assert.equal(result.body.code, 'PROMOTION_CODE_INVALID', code);
      }
      const bad = await preview('bad code'); assert.equal(bad.status, 400);
      assert.equal((await list(expired.code)).items.length, 0);
    });
    await t.test('selected service and fixed/percent codes price correctly without stacking automatic discount', async () => {
      assert.equal((await list('ST3SELECTED')).items[0].id, selected.id);
      for (const [code, final, discount, id] of [['st3manual20', '80.00', '20.00', manual.id], ['ST3SELECTED', '80.00', '20.00', selected.id], ['ST3FIXED15', '85.00', '15.00', fixed.id]]) {
        const response = await preview(code); assert.equal(response.status, 200); assert.equal(response.body.totalOriginalAmount, '100.00');
        assert.equal(response.body.totalEstimatedAmount, final); assert.equal(response.body.totalDiscountAmount, discount); assert.equal(response.body.items[0].promotionId, id);
      }
      const stronger = await make('ST3AUTO30', { autoApply: true, value: '30' });
      const response = await preview('ST3MANUAL20'); assert.equal(response.status, 200); assert.equal(response.body.totalEstimatedAmount, '70.00'); assert.equal(response.body.items[0].promotionId, stronger.id);
      const disabled = await request('/promotions/' + stronger.id, { active: false }, f.ownerToken, 'PATCH'); assert.equal(disabled.status, 200);
    });
    await t.test('query validation and district whitelist remain separate', async () => {
      const result = await api.districts({ includeCodes: true, search: 'TEST ONLY district', limit: 6 }); assert.ok(Array.isArray(result.items)); assert.equal(requests.at(-1).url.searchParams.has('includeCodes'), false);
      const invalid = await currentClientFetch(apiBase + '/promotions/service/' + f.service.id + '?includeCodes=invalid'); assert.equal(invalid.status, 400);
    });
    await t.test('page navigation preserves manual flag and yields stable, disjoint pages', async () => {
      for (let index = 0; index < 8; index++) await make('ST3PAGE' + index, { value: '1' });
      const first = await list('ST3PAGE'), second = await list('ST3PAGE', { page: 2 });
      assert.equal(first.total, 8); assert.equal(second.total, 8); assert.equal(first.items.length, 6); assert.equal(second.items.length, 2); assert.equal(second.page, 2);
      assert.equal(new Set([...first.items, ...second.items].map(p => p.id)).size, 8);
      assert.deepEqual((await list('ST3PAGE')).items.map(p => p.id), first.items.map(p => p.id));
    });
    await t.test('actual Mobile adapter/decoder and Web adapter agree on service discovery, page and legacy defaults', async () => {
      const mobile = await mobileAdapter(apiBase), primary = { kind: 'service', service: f.service, branch: f.branch, business: f.business };
      for (const [search, page] of [['ST3MANUAL20', 1], ['ST3PAGE', 2], ['ST3EXPIRED', 1]]) {
        const actual = await mobile.findForBooking(primary, { search, page }), web = await list(search, { page });
        assert.equal(actual.total, web.total); assert.deepEqual(Array.from(actual.items, p => p.id), web.items.map(p => p.id));
      }
      const legacy = await mobile.list(primary); assert.equal(legacy.total, 1); assert.equal(legacy.items[0].id, automatic.id);
    });
    await t.test('previewed code persists identical price/promotion snapshots and replays idempotently on create', async () => {
      const date = new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10), input = { ...f.body(date + 'T10:00:00+07:00', f.staff[0].id), promotionCode: 'ST3MANUAL20' };
      const key = 'stage3-booking-' + randomUUID(), first = await request('/bookings', input, customer.token, 'POST', { 'Idempotency-Key': key });
      assert.equal(first.status, 201, JSON.stringify(first.body));
      const replay = await request('/bookings', input, customer.token, 'POST', { 'Idempotency-Key': key }); assert.equal(replay.status, 201); assert.equal(replay.body.id, first.body.id);
      const stored = await db.booking.findUniqueOrThrow({ where: { id: first.body.id } }), units = await db.bookingService.findMany({ where: { bookingId: first.body.id } });
      assert.equal(stored.totalEstimatedAmount.toFixed(2), '80.00'); assert.equal(stored.totalDiscountAmount.toFixed(2), '20.00'); assert.equal(units.length, 1); assert.equal(units[0].promotionId, manual.id); assert.equal(units[0].priceFinalSnapshot.toFixed(2), '80.00');
    });
    await t.test('real booking promotion component searches, pages, selects/applies/removes a code over real HTTP', async () => {
      const built = await webRequire('esbuild').build({ stdin: { contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Offers from './src/components/booking/BookingPromotions.jsx';import{customerBookingApi}from './src/api/customerBookingApi.js';const recipe=${JSON.stringify(fixtureRecipe)};function Host(){const[code,setCode]=useState(''),[quote,setQuote]=useState(null);return <><Offers kind="service" itemId=${JSON.stringify(f.service.id)} recipe={recipe} code={code} quote={quote} onChange={async next=>{setCode(next);setQuote(await customerBookingApi.preview({...recipe,...(next?{promotionCode:next}:{})}));}}/><output aria-label="Fixture total">{quote?.totalEstimatedAmount}</output></>};createRoot(document.getElementById('root')).render(<Host/>);`, resolveDir: web, loader: 'jsx' }, bundle: true, write: false, platform: 'browser', format: 'iife', outfile: 'stage3-fixture.js', define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE: '/api/v1' }), 'process.env.NODE_ENV': '"production"' }, jsx: 'automatic' });
      browserJS = built.outputFiles.find(f => f.path.endsWith('.js')).text; browserCSS = built.outputFiles.find(f => f.path.endsWith('.css'))?.text || '';
      browser = await webRequire('@playwright/test').chromium.launch({ headless: true, ...(process.env.GLOWME_BROWSER_EXECUTABLE ? { executablePath: process.env.GLOWME_BROWSER_EXECUTABLE } : process.env.GLOWME_BROWSER_CHANNEL ? { channel: process.env.GLOWME_BROWSER_CHANNEL } : {}) }); const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = [];
      page.on('pageerror', error => errors.push(error.message)); await page.goto(base + '/stage3-fixture');
      await page.getByRole('button', { name: 'Tìm ưu đãi của cơ sở' }).click();
      const search = page.getByRole('textbox', { name: 'Tìm tên hoặc mã ưu đãi' });
      await search.fill('ST3PAGE'); await page.getByRole('button', { name: 'Tìm ưu đãi', exact: true }).click();
      await page.getByText('Trang 1 / 2', { exact: true }).waitFor(); await page.getByRole('button', { name: 'Sau', exact: true }).click(); await page.getByText('Trang 2 / 2', { exact: true }).waitFor();
      await search.fill('ST3MANUAL20'); await search.press('Enter'); await page.getByRole('article').filter({hasText:'ST3MANUAL20'}).getByRole('button', { name: 'Dùng mã', exact: true }).click();
      await page.getByRole('button', { name: 'Bỏ mã', exact: true }).waitFor(); await page.getByLabel('Fixture total').filter({ hasText: '80.00' }).waitFor();
      await page.getByRole('button', { name: 'Bỏ mã', exact: true }).click(); await page.getByLabel('Fixture total').filter({ hasText: '90.00' }).waitFor();
      await page.getByRole('textbox', { name: 'Mã ưu đãi', exact: true }).fill('ST3UNKNOWN'); await page.getByRole('button', { name: 'Áp dụng mã', exact: true }).click(); await page.getByRole('alert').waitFor();
      assert.equal(await page.getByRole('button', { name: 'Bỏ mã', exact: true }).count(), 0); assert.deepEqual(errors, []);
      await browser.close(); browser = null;
    });
  } finally { if (browser) await browser.close(); await app.close(); }
});
