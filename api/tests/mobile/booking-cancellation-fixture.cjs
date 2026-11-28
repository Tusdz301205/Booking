const { load } = require('./source-harness.cjs'), { randomUUID } = require('node:crypto'), { session } = require('./booking-create-harness.cjs');
function setup({ guest = false, transport, commands = false, realClock = false, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  let now = Date.parse('2062-01-01T00:00:00.000Z'); class Clock extends Date { static now() { return now; } }
  const calls = [], h = load('src/api/bookingCancellation.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/utils/bookingCancellationContract.ts', ...(commands ? ['src/api/bookingCreate.ts'] : [])],
    mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID } }, globals: { Error, Date: realClock ? Date : Clock,
      fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.bookingCancellationApi, Error: h.entry.BookingCancellationError, client, auth: h.modules['src/api/auth.ts'].authApi,
    history: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, contract: h.modules['src/utils/bookingCancellationContract.ts'], create: h.modules['src/api/bookingCreate.ts']?.bookingCreateApi, calls,
    get now() { return now; }, advance(ms) { now += ms; }, reply(index, body, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(body), { status, headers })); } };
}
module.exports = { setup, session };
