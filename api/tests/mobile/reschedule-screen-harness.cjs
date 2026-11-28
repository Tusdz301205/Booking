const { harness } = require('./public-resource-harness.cjs'), { detail, slots } = require('./reschedule-slots-fixture.cjs'), { session } = require('./booking-create-harness.cjs'), { randomUUID } = require('node:crypto');
const { all, settle } = require('./history-screen-harness.cjs');
exports.setup = ({ guest = false, ...options } = {}) => {
  const auth = { phase: guest ? 'GUEST' : 'AUTHENTICATED', isLoggedIn: !guest, canRetry: false, error: null, retryRestore: async () => {}, logout: async () => { client.clearApiSession(); auth.phase = 'GUEST'; auth.isLoggedIn = false; } }, state = { focused: true }, listeners = new Set(), alerts = [], routes = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } };
  const navigation = { goBack: () => routes.push(['BACK']), getParent: () => ({ navigate: (...args) => routes.push(args) }) };
  const h = harness({ entry: 'src/screens/RescheduleScreen.tsx', also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/bookingCreate.ts'], mocks: {
    'react-native': { AppState: app, Alert: { alert: (...args) => alerts.push(args) }, ActivityIndicator: 'ActivityIndicator', ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: value => value } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' }, '@react-navigation/native': { useIsFocused: () => state.focused }, '../context/AuthContext': { useAuth: () => auth }, 'expo-crypto': { randomUUID },
    '../ui': Object.fromEntries(['AppButton', 'Chip', 'EmptyState', 'Notice', 'ScreenHeader', 'TextField'].map(name => [name, name])),
  }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session()); const row = detail(), route = { params: { bookingId: row.id } }, rules = { configured: false, policy: { leadTimeMinutes: 60, bookingHorizonDays: 90, pendingHoldMinutes: 15, cancellationHours: 2, rescheduleHours: 1, earlyCheckInMinutes: 30, noShowGraceMinutes: 15, defaultBufferMinutes: 0, confirmationMode: 'MANUAL', maxFutureBookings: 12, maxPendingBookings: 3 } };
  const render = () => h.render({ route, navigation }), frame = () => { const tree = render(); h.flush(); return tree; };
  const response = index => { const call = h.calls[index], url = new URL(call.url); if (url.pathname.endsWith('/booking-policy')) return rules;
    if (url.pathname.endsWith('/reschedule-slots')) return { ...slots(row, url.searchParams.get('date')), serverNow: new Date(h.now).toISOString() };
    if (call.init.method === 'GET') return row;
    if (url.pathname.endsWith('/change-requests')) { const input = JSON.parse(call.init.body), request = { id: randomUUID(), requestType: 'RESCHEDULE', status: 'PENDING', version: 0, reason: input.reason, proposedStartAt: input.proposedStartAt, proposedEndAt: new Date(Date.parse(input.proposedStartAt) + 20 * 60000).toISOString(), proposedStaffId: null, expiresAt: new Date(h.now + 3600000).toISOString(), reviewedAt: null, reviewNote: null, createdAt: new Date(h.now).toISOString() }; row.changeRequestCount = 1; row.recentChangeRequests = [request]; return { id: request.id, bookingId: row.id, resultVersion: 1 }; }
    throw Error('Unhandled Reschedule fixture');
  };
  const reply = (index, body, status = 200, headers = {}) => { if (h.calls[index].responded) throw Error('Already replied'); h.calls[index].responded = true; h.reply(index, body ?? response(index), status, headers); };
  async function ready() { let tree; for (let round = 0; round < 10; round++) { tree = frame(); await settle(); const reads = h.calls.map((call, index) => ({ call, index })).filter(({ call }) => !call.responded && call.init.method === 'GET'); if (!reads.length) return frame(); for (const { index } of reads) reply(index); await settle(); } throw Error('Reschedule read loop'); }
  return { h, client, auth, authApi: h.modules['src/api/auth.ts'].authApi, history: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, create: h.modules['src/api/bookingCreate.ts'].bookingCreateApi, state, app, listeners, alerts, routes, navigation, row, route, rules, render, frame, response, reply, ready, emit(value) { app.currentState = value; for (const listener of [...listeners]) listener(value); } };
};
exports.all = all; exports.settle = settle;
