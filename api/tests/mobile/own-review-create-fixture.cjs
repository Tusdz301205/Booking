const { load } = require('./source-harness.cjs'), { booking, review, session } = require('./own-reviews-fixture.cjs'), { randomUUID } = require('node:crypto');
function input(row) { return { rating: 4, comment: ' TEST ONLY tra\u0309i nghiê\u0323m ', itemRatings: row.items.map((unit, index) => ({ bookingServiceId: unit.id, rating: index % 5 + 1, comment: index % 2 ? null : ' TEST ONLY unit ' + index + ' ' })) }; }
function saved(attempt, row) { const result = review(row); result.rating = attempt.input.rating; result.comment = attempt.input.comment ?? null; result.itemRatings = attempt.input.itemRatings.map(unit => ({ ...result.itemRatings.find(item => item.bookingServiceId === unit.bookingServiceId), rating: unit.rating, comment: unit.comment ?? null })); return result; }
function setup({ guest = false, transport, realClock = false, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  let now = Date.parse('2062-01-01T00:00:00.000Z'); class Clock extends Date { static now() { return now; } }
  const calls = [], h = load('src/api/ownReviewCreate.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/bookingCreate.ts', 'src/api/ownReviews.ts', 'src/utils/ownReviewCreateContract.ts'], mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID } }, globals: { Error, Date: realClock ? Date : Clock,
    fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.ownReviewCreateApi, client, auth: h.modules['src/api/auth.ts'].authApi, booking: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, create: h.modules['src/api/bookingCreate.ts'].bookingCreateApi, reads: h.modules['src/api/ownReviews.ts'].ownReviewsApi, contract: h.modules['src/utils/ownReviewCreateContract.ts'], calls,
    get now() { return now; }, advance(ms) { now += ms; }, reply(index, body, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(body), { status, headers })); } };
}
module.exports = { setup, booking, input, saved, session };
