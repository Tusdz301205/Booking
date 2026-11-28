const { load } = require('./source-harness.cjs'), { randomUUID } = require('node:crypto');
const { session, input, receipt } = require('./recurring-create-harness.cjs');
function setup({ guest = false, realClock = false, transport, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  const calls = [], timers = new Map(); let now = Date.parse('2062-01-01T00:00:00.000Z'), sequence = 0, keys = 0; class Clock extends Date { static now() { return now; } }
  const h = load('src/context/recurringCheckout.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/recurringPreview.ts'], mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID: () => { keys++; return randomUUID(); } } },
    globals: { Error, fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); },
      ...(!realClock ? { Date: Clock, setTimeout: (fn, delay) => { const id = ++sequence; timers.set(id, { at: now + delay, fn }); return id; }, clearTimeout: id => timers.delete(id) } : {}) } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session()); const store = h.entry.createRecurringCheckout();
  return { store, client, auth: h.modules['src/api/auth.ts'].authApi, preview: h.modules['src/api/recurringPreview.ts'].recurringPreviewApi, calls, timers, get keys() { return keys; }, get now() { return now; }, actions() { return store.bind(); },
    reply(index, value, status = 201, headers = {}) { calls[index].resolve(new Response(JSON.stringify(value), { status, headers })); },
    advance(ms) { const target = now + ms; let count = 0; for (;;) { const next = [...timers].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; if (++count > 100) throw Error('TEST ONLY timerloop'); now = next[1].at; timers.delete(next[0]); next[1].fn(); } now = target; } };
}
module.exports = { setup, session, input, receipt };
