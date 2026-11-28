const { harness } = require('./public-resource-harness.cjs'), { session } = require('./booking-create-harness.cjs'), { randomUUID } = require('node:crypto');
const { all, settle } = require('./history-screen-harness.cjs');
exports.setup = ({ guest = false, commands = false, ...options } = {}) => {
  const state = { parentCurrent: true }, listeners = new Set(), app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } };
  const h = harness({ entry: 'src/components/BookingStatusHistory.tsx', also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', ...(commands ? ['src/api/bookingCreate.ts', 'src/api/bookingCancellation.ts'] : [])], mocks: {
    'react-native': { AppState: app, View: 'View', Text: 'Text', StyleSheet: { create: value => value } }, 'expo-crypto': { randomUUID },
    '../ui': Object.fromEntries(['AppButton', 'EmptyState', 'LoadingState', 'StatusPill'].map(name => [name, name])),
  }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  const props = { bookingId: randomUUID(), proof: {}, current: () => state.parentCurrent, enabled: true };
  const rows = Array.from({ length: 21 }, (_, index) => ({ id: randomUUID(), fromStatus: index === 0 ? null : index === 1 ? 'PENDING' : 'CONFIRMED', toStatus: index === 0 ? 'PENDING' : 'CONFIRMED', reason: 'TEST ONLY status event ' + index, occurredAt: new Date(Date.parse('2026-10-18T00:00:00Z') + index * 60000).toISOString() }));
  const render = () => h.render(props), frame = () => { const tree = render(); h.flush(); return tree; };
  const response = index => { const q = new URL(h.calls[index].url).searchParams, page = +q.get('page'), limit = +q.get('limit'), sorted = [...rows].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id)); return { items: sorted.slice((page - 1) * limit, page * limit), total: sorted.length, page, limit }; };
  function reply(index, body = response(index), status = 200, headers = {}) { h.calls[index].responded = true; h.reply(index, body, status, headers); }
  async function ready() { for (let round = 0; round < 8; round++) { frame(); await settle(); const pending = h.calls.map((call, index) => ({ call, index })).filter(({ call }) => !call.responded); if (!pending.length) return frame(); for (const { index } of pending) reply(index); await settle(); } throw Error('History widget loop'); }
  return { h, client, auth: h.modules['src/api/auth.ts'].authApi, history: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, create: h.modules['src/api/bookingCreate.ts']?.bookingCreateApi, cancel: h.modules['src/api/bookingCancellation.ts']?.bookingCancellationApi,
    state, app, listeners, props, rows, render, frame, response, reply, ready, emit(value) { app.currentState = value; for (const listener of [...listeners]) listener(value); } };
};
module.exports.all = all; module.exports.settle = settle;
