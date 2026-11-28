const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto'), { load } = require('./source-harness.cjs');
const contract = load('src/utils/publicReviewContract.ts'), serviceId = randomUUID(), staffId = randomUUID();
const unit = (rating = 3, unitOrdinal = 0) => ({ rating, comment: null, staff: { id: staffId, name: 'TEST ONLY Staff' }, service: { serviceId, serviceNameSnapshot: 'TEST ONLY purchased Service', variantNameSnapshot: 'TEST ONLY purchased Variant', comboNameSnapshot: 'TEST ONLY purchased Combo', selectionOrder: 0, unitOrdinal } });
const review = () => ({ id: randomUUID(), rating: 4, customerName: 'TEST ONLY Customer', comment: 'TEST ONLY Booking comment', createdAt: '2026-10-18T00:00:00.000Z', itemRatings: [unit()] });
const page = () => ({ items: [review()], total: 1, page: 1, limit: 20, metrics: { reviewCount: 1, overallRatingAverage: 4, ratedUnitCount: 1, unitRatingAverage: 3 } });
const parse = (value, kind = 'service', id = serviceId, query = {}) => contract.publicReviewPage(value, contract.publicReviewQuery(query), kind, id);
const bad = value => assert.throws(() => parse(value), error => error.status === 502);
test('public review photos stay bounded and use only the matching public media route, never an authenticated attachment URL', () => {
  const raw=page(),mediaId=randomUUID();raw.items[0].photos=[{id:randomUUID(),mediaId,contentUrl:`/api/v1/media/public/${mediaId}`}];
  const result=parse(raw);assert.equal(result.items[0].photos[0].mediaId,mediaId);assert.ok(Object.isFrozen(result.items[0].photos));
  for(const contentUrl of [`/api/v1/media/${mediaId}/content`,'https://evil.invalid/photo',`/api/v1/media/public/${randomUUID()}`]){raw.items[0].photos[0].contentUrl=contentUrl;bad(raw);}
});

test('safe immutable public Review retains separate Booking/unit averages and purchased names without private identifiers or fake metrics', () => {
  const raw = page(); raw.bookingId = randomUUID(); raw.metrics.private = 'PRIVATE'; raw.items[0].bookingId = randomUUID(); raw.items[0].customerId = randomUUID(); raw.items[0].visibility = 'PRIVATE'; raw.items[0].itemRatings[0].bookingServiceId = randomUUID(); raw.items[0].itemRatings[0].staff.private = 'PRIVATE';
  const value = parse(raw); assert.equal(value.metrics.overallRatingAverage, 4); assert.equal(value.metrics.unitRatingAverage, 3); assert.equal(value.items[0].itemRatings[0].service.variantNameSnapshot, 'TEST ONLY purchased Variant');
  assert.equal(JSON.stringify(value).includes('PRIVATE'), false); assert.equal('bookingId' in value.items[0], false); assert.equal('bookingServiceId' in value.items[0].itemRatings[0], false);
  for (const object of [value, value.metrics, value.items, value.items[0], value.items[0].itemRatings, value.items[0].itemRatings[0], value.items[0].itemRatings[0].service, value.items[0].itemRatings[0].staff]) assert.ok(Object.isFrozen(object));
  raw.items[0].itemRatings[0].service.serviceNameSnapshot = 'CHANGED'; assert.equal(value.items[0].itemRatings[0].service.serviceNameSnapshot, 'TEST ONLY purchased Service');
});
test('service/staff targets require every attributed unit to match the requested real ID, while Business supports overall-only reviews', () => {
  const foreign = page(); foreign.items[0].itemRatings[0].service.serviceId = randomUUID(); bad(foreign);
  assert.throws(() => parse(page(), 'staff', randomUUID()), error => error.status === 502);
  assert.equal(parse(page(), 'staff', staffId).items.length, 1);
  const overallOnly = page(); overallOnly.items[0].itemRatings = []; overallOnly.metrics.ratedUnitCount = 0; overallOnly.metrics.unitRatingAverage = null;
  assert.equal(parse(overallOnly, 'business', randomUUID()).metrics.unitRatingAverage, null); bad(overallOnly);
});
test('true zero, past-last positive total and fractional averages remain honest distinct states; zero averages must be null', () => {
  const empty = { items: [], total: 0, page: 1, limit: 20, metrics: { reviewCount: 0, overallRatingAverage: null, ratedUnitCount: 0, unitRatingAverage: null } }; assert.equal(parse(empty).total, 0);
  const later = { ...page(), items: [], page: 2 }; assert.equal(parse(later, 'service', serviceId, { page: 2 }).total, 1);
  for (const patch of [{ overallRatingAverage: 0 }, { unitRatingAverage: 0 }, { ratedUnitCount: 1, unitRatingAverage: 3 }]) bad({ ...empty, metrics: { ...empty.metrics, ...patch } });
  const fractional = page(); fractional.items.push({ ...review(), rating: 3 }); fractional.total = 2; fractional.metrics = { reviewCount: 2, overallRatingAverage: 3.5, ratedUnitCount: 2, unitRatingAverage: 3 }; assert.equal(parse(fractional).metrics.overallRatingAverage, 3.5);
});
test('metrics cannot disagree with totals, loaded ratings, loaded units, filter or complete-page averages', () => {
  for (const patch of [{ reviewCount: 2 }, { overallRatingAverage: null }, { overallRatingAverage: 5 }, { ratedUnitCount: 0, unitRatingAverage: null }, { unitRatingAverage: 4 }, { unitRatingAverage: NaN }, { reviewCount: '1' }]) bad({ ...page(), metrics: { ...page().metrics, ...patch } });
  assert.throws(() => parse(page(), 'service', serviceId, { rating: 3 }), error => error.status === 502);
  const short = page(); short.total = 2; short.metrics.reviewCount = 2; short.metrics.ratedUnitCount = 2; bad(short);
});
test('duplicate review IDs/unit positions, malformed UUIDs/timestamps/ratings and missing purchased fields fail502 before publication', () => {
  for (const patch of [{ id: 'bad' }, { rating: 0 }, { rating: 4.5 }, { createdAt: '2026-02-30T00:00:00.000Z' }, { customerName: '' }, { comment: 'x'.repeat(4001) }, { itemRatings: [] }]) { const value = page(); Object.assign(value.items[0], patch); bad(value); }
  const duplicates = page(); duplicates.items.push(duplicates.items[0]); duplicates.total = 2; duplicates.metrics.reviewCount = 2; bad(duplicates);
  for (const change of [row => row.itemRatings.push(unit(3, 0)), row => row.itemRatings[0].staff = null, row => row.itemRatings[0].service.serviceNameSnapshot = undefined, row => row.itemRatings[0].service.unitOrdinal = 100]) { const value = page(); change(value.items[0]); bad(value); }
});
test('query allows bounded pages and overall rating1..5 only, rejects private/branch/retired filters and ignores inherited rating', () => {
  const good = contract.publicReviewQuery({ page: 2, limit: 1, rating: 4 }); assert.equal(good.page, 2); assert.equal(good.rating, 4);
  for (const input of [null, [], { page: 0 }, { limit: 101 }, { rating: '4' }, { rating: null }, { rating: 6 }, { branchId: randomUUID() }, { visibility: 'PRIVATE' }, { customerId: randomUUID() }, { search: 'TEST' }]) assert.throws(() => contract.publicReviewQuery(input), error => error.status === 400);
  assert.equal(contract.publicReviewQuery(Object.create({ rating: 4 })).rating, undefined);
});
test('one current public Review request sends canonical kind/ID/page/rating and exact AbortSignal, without credentials or write/manage helpers', async () => {
  const calls = [], api = load('src/api/publicReviews.ts', { mocks: { '../config/api': { API_BASE_URL: 'https://mobile-test.invalid/api/v1' } }, globals: { fetch: async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(page())); } } }).publicReviewsApi;
  const controller = new AbortController(), result = await api.list('service', serviceId.toUpperCase(), { rating: 4 }, { signal: controller.signal });
  assert.equal(result.items.length, 1); const call = calls[0], u = new URL(call.url); assert.equal(u.pathname, '/api/v1/reviews/service/' + serviceId); assert.equal(u.searchParams.get('rating'), '4'); assert.equal(call.init.signal, controller.signal); assert.equal(call.init.credentials, 'omit'); assert.equal(calls.length, 1);
  for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(call.init.headers.has(header), false); assert.deepEqual(Object.keys(api), ['list']);
  for (const [kind, id, query] of [['branch', randomUUID(), {}], ['manage', randomUUID(), {}], ['service', '../manage', {}], ['service', serviceId, { limit: 101 }]]) await assert.rejects(api.list(kind, id, query), error => error.status === 400);
  assert.equal(calls.length, 1);
});
test('404/429/503/network failures keep current error/RetryAfter semantics, with no false empty or automatic replay', async () => {
  for (const status of [404, 429, 503, 0]) {
    let calls = 0; const api = load('src/api/publicReviews.ts', { mocks: { '../config/api': { API_BASE_URL: 'https://mobile-test.invalid/api/v1' } }, globals: { fetch: async () => { calls++; if (!status) throw Error('TEST ONLY offline'); return new Response(JSON.stringify({ message: 'TEST ONLY failure' }), { status, headers: { 'Retry-After': '2' } }); } } }).publicReviewsApi;
    await assert.rejects(api.list('service', serviceId), error => error.status === status && (!status || error.retryAfterMs === 2000)); assert.equal(calls, 1);
  }
});
