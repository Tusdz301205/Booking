const { harness } = require('./public-resource-harness.cjs'), { detail } = require('./booking-history-fixture.cjs'), { session } = require('./booking-create-harness.cjs'), { randomUUID } = require('node:crypto');
const { all, settle } = require('./history-screen-harness.cjs');
exports.setup = ({ guest = false, commands = false, ...options } = {}) => {
  let logouts = 0, persistedReview = null;
  const auth = { phase: guest ? 'GUEST' : 'AUTHENTICATED', isLoggedIn: !guest, canRetry: false, error: null, retryRestore: async () => {}, logout: async () => { logouts++; client.clearApiSession(); auth.phase = 'GUEST'; auth.isLoggedIn = false; } }, state = { focused: true }, listeners = new Set(), routes = [], links = [], alerts = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } };
  const navigation = { navigate: (...args) => routes.push(args), goBack: () => routes.push(['BACK']), getParent: () => ({ navigate: (...args) => routes.push(args) }) };
  const h = harness({ entry: 'src/screens/AppointmentDetailScreen.tsx', also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/branchBookingRules.ts', 'src/api/ownReviews.ts', 'src/api/ownReviewCreate.ts', 'src/components/WriteReviewSheet.tsx', ...(commands ? ['src/api/bookingCreate.ts'] : [])], mocks: {
    'react-native': { AppState: app, Alert: { alert: (...args) => alerts.push(args) }, Linking: { openURL: async url => links.push(url) }, TouchableOpacity: 'TouchableOpacity', ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: value => value } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' }, '@expo/vector-icons': { Ionicons: 'Ionicons' }, '@react-navigation/native': { useIsFocused: () => state.focused }, '../context/AuthContext': { useAuth: () => auth }, 'expo-crypto': { randomUUID },
    '../ui': Object.fromEntries(['AppButton', 'EmptyState', 'LoadingState', 'Notice', 'TextField', 'SheetModal'].map(name => [name, name])),
  }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  const row = detail(), route = { params: { id: row.id } }, rules = { configured: false, policy: { leadTimeMinutes: 60, bookingHorizonDays: 90, pendingHoldMinutes: 15, cancellationHours: 2, rescheduleHours: 1, earlyCheckInMinutes: 30, noShowGraceMinutes: 15, defaultBufferMinutes: 0, confirmationMode: 'MANUAL', maxFutureBookings: 12, maxPendingBookings: 3 } };
  const render = () => h.render({ route, navigation }), frame = () => { const tree = render(); h.flush(); return tree; };
  function response(index) {
    const call = h.calls[index], url = new URL(call.url), method = call.init.method ?? 'GET';
    if (url.pathname.endsWith('/booking-policy')) return rules;
    if (url.pathname.includes('/reviews/booking/')) return { bookingId: row.id, eligible: row.status === 'COMPLETED' && persistedReview === null, review: persistedReview };
    if (url.pathname.endsWith('/reviews') && method === 'POST') { persistedReview = require('./own-review-create-fixture.cjs').saved({ input: JSON.parse(call.init.body) }, row); return persistedReview; }
    if (method === 'GET') return row;
    if (url.pathname.endsWith('/cancel')) { row.status = 'CANCELLED'; row.version++; row.pendingExpiresAt = null; row.historyCount++; return { id: row.id, status: row.status, version: row.version }; }
    if (url.pathname.endsWith('/change-requests')) {
      const body = JSON.parse(call.init.body), request = { id: randomUUID(), requestType: 'CANCEL', status: 'PENDING', version: 0, reason: body.reason, proposedStartAt: null, proposedEndAt: null, proposedStaffId: null, expiresAt: new Date(h.now + 3600000).toISOString(), reviewedAt: null, reviewNote: null, createdAt: new Date(h.now).toISOString() };
      row.recentChangeRequests = [request]; row.changeRequestCount++; return { id: request.id, bookingId: row.id, resultVersion: 1 };
    }
    throw Error('Unhandled response');
  }
  const reply = (index, body, status = 200, headers = {}) => { const call = h.calls[index]; if (call.responded) throw Error('Already replied'); call.responded = true; h.reply(index, body === undefined ? response(index) : body, status, headers); };
  async function ready() { let tree, idle = 0; for (let round = 0; round < 12; round++) { tree = frame(); await settle(); const pending = h.calls.map((call, index) => ({ call, index })).filter(({ call }) => !call.responded && (call.init.method ?? 'GET') === 'GET'); if (!pending.length) { if (++idle >= 2) return frame(); continue; } idle = 0; for (const { index } of pending) reply(index); await settle(); } throw Error('Detail read loop'); }
  return { h, auth, client, authApi: h.modules['src/api/auth.ts'].authApi, history: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, rulesApi: h.modules['src/api/branchBookingRules.ts'].branchBookingRulesApi, create: h.modules['src/api/bookingCreate.ts']?.bookingCreateApi, state, app, listeners, routes, links, alerts, row, route, rules, render, frame, response, reply, ready,
    get logouts() { return logouts; }, setReview(value) { persistedReview = value; }, get review() { return persistedReview; }, emit(value) { app.currentState = value; for (const listener of [...listeners]) listener(value); },
    setStart(hours) { const delta = h.now + hours * 3600000 - Date.parse(row.startAt); for (const unit of row.items) { unit.startAt = new Date(Date.parse(unit.startAt) + delta).toISOString(); unit.endAt = new Date(Date.parse(unit.endAt) + delta).toISOString(); } row.startAt = new Date(Date.parse(row.startAt) + delta).toISOString(); row.endAt = new Date(Date.parse(row.endAt) + delta).toISOString(); row.status = 'CONFIRMED'; row.pendingExpiresAt = null; } };
};
module.exports.all = all; module.exports.settle = settle;
