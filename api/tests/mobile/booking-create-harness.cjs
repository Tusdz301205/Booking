const { load } = require('./source-harness.cjs'), { randomUUID } = require('node:crypto');
const session = () => ({ accessToken: 'TEST ONLY ACCESS', refreshToken: 'TEST ONLY REFRESH', expiresIn: 900, sessionId: randomUUID(), workspace: 'CUSTOMER',
  user: { id: randomUUID(), email: 'test@example.invalid', fullName: 'TEST ONLY Customer' }, scopes: [{ role: 'CUSTOMER', businessId: null, branchId: null }] });
const input = () => ({ branchId: randomUUID(), selections: [{ serviceId: randomUUID(), quantity: 1 }], startAt: '2062-01-02T09:00:00+07:00', contact: { name: ' TEST ONLY A ', phone: '+84 (90) 123-4567' } });
const receipt = () => ({ id: randomUUID(), bookingCode: 'BB-' + randomUUID(), resultVersion: 1 });
function setup({ guest = false, crypto = randomUUID, transport, now, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  const calls = []; let keys = 0;
  const h = load('src/api/bookingCreate.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/utils/bookingCreateContract.ts'],
    mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID: () => { keys++; return crypto(); } } },
    globals: { Error, Date: now ? class extends Date { static now() { return now(); } } : Date,
      fetch: transport ?? ((url, init) => new Promise((resolve, reject) => calls.push({ url, init, resolve, reject }))) } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.bookingCreateApi, client, auth: h.modules['src/api/auth.ts'].authApi, contract: h.modules['src/utils/bookingCreateContract.ts'], calls,
    get keys() { return keys; }, reply(index, value, status = 201, headers = {}) { calls[index].resolve(new Response(JSON.stringify(value), { status, headers })); } };
}
module.exports = { setup, session, input, receipt };
