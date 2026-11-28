const { load } = require('./source-harness.cjs'), { randomUUID } = require('node:crypto');
const { session } = require('./booking-create-harness.cjs');
const input = () => ({ branchId: randomUUID(), selections: [{ serviceId: randomUUID(), quantity: 1 }], staffMode: 'ANY_AVAILABLE', frequency: 'WEEKLY', startDate: '2062-01-02', preferredTime: '09:00', occurrenceCount: 2, contact: { name: ' TEST ONLY Recurring ', phone: '+84 (90) 123-4567' } });
const receipt = (count = 2) => ({ id: randomUUID(), resultVersion: 1, occurrences: Array.from({ length: count }, (_, ordinal) => ({ ordinal, bookingId: randomUUID() })) });
function setup({ guest = false, crypto = randomUUID, transport, realClock = false, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  const calls = []; let keys = 0, now = Date.parse('2062-01-01T00:00:00.000Z'); class Clock extends Date { static now() { return now; } }
  const h = load('src/api/recurringCreate.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/utils/recurringCreateContract.ts', 'src/api/recurringPreview.ts'],
    mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID: () => { keys++; return crypto(); } } }, globals: { Error, ...(!realClock ? { Date: Clock } : {}),
      fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.recurringCreateApi, client, auth: h.modules['src/api/auth.ts'].authApi, preview: h.modules['src/api/recurringPreview.ts'].recurringPreviewApi, contract: h.modules['src/utils/recurringCreateContract.ts'], calls,
    get keys() { return keys; }, get now() { return now; }, advance(ms) { now += ms; }, reply(index, value, status = 201, headers = {}) { calls[index].resolve(new Response(JSON.stringify(value), { status, headers })); } };
}
module.exports = { setup, session, input, receipt };
