const { harness } = require('./public-resource-harness.cjs'), { detail, date, slots, session } = require('./reschedule-slots-fixture.cjs');
exports.setup = ({ guest = false, ...options } = {}) => {
  const booking = detail(), listeners = new Set(), historical = []; let parentCurrent = true;
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, fn) => { if (app.isAvailable === false) throw Error('Unavailable Native subscription'); listeners.add(fn); historical.push(fn); return { remove: () => listeners.delete(fn) }; } };
  const h = harness({ entry: 'src/hooks/useRescheduleSlots.ts', also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/bookingCreate.ts'], mocks: { 'react-native': { AppState: app }, 'expo-crypto': { randomUUID: require('node:crypto').randomUUID } }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  const source = { booking, isCurrent: value => parentCurrent && value === props.source?.booking }, props = { source, date, enabled: true };
  const render = () => h.render(props.source, props.date, props.enabled), frame = () => { const view = render(); h.flush(); return view; };
  return { booking, source, props, app, h, client, listeners, historical, auth: h.modules['src/api/auth.ts'].authApi, bookingApi: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, create: h.modules['src/api/bookingCreate.ts'].bookingCreateApi,
    render, frame, body: (starts) => slots(props.source.booking, props.date, starts), revokeParent: () => { parentCurrent = false; }, restoreParent: () => { parentCurrent = true; }, emit: state => { app.currentState = state; for (const fn of [...listeners]) fn(state); } };
};
exports.settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
