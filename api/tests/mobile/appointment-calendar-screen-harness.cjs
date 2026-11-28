const { harness } = require('./public-resource-harness.cjs'), { detail } = require('./booking-history-fixture.cjs'), { session } = require('./booking-create-harness.cjs'), { summary, day } = require('./booking-calendar-fixture.cjs'), { randomUUID } = require('node:crypto');
const { all, settle } = require('./history-screen-harness.cjs');
exports.setup = ({ guest = false, commands = false, ...options } = {}) => {
  let logouts = 0;
  const auth = { phase: guest ? 'GUEST' : 'AUTHENTICATED', isLoggedIn: !guest, canRetry: false, error: null, retryRestore: async () => {}, logout: async () => { logouts++; client.clearApiSession(); auth.phase = 'GUEST'; auth.isLoggedIn = false; } }, state = { focused: true }, listeners = new Set(), routes = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } };
  const navigation = { navigate: (...args) => routes.push(args), goBack: () => routes.push(['BACK']), getParent: () => ({ navigate: (...args) => routes.push(args) }) };
  const h = harness({ entry: 'src/screens/AppointmentCalendarScreen.tsx', also: ['src/api/client.ts', 'src/api/auth.ts', 'src/components/AppointmentCalendar.tsx', ...(commands ? ['src/api/recurringCreate.ts', 'src/api/bookingCreate.ts'] : [])], mocks: {
    'react-native': { AppState: app, Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: value => value } }, '@expo/vector-icons': { Ionicons: 'Ionicons' }, '@react-navigation/native': { useIsFocused: () => state.focused }, '../context/AuthContext': { useAuth: () => auth }, 'expo-crypto': { randomUUID },
    '../ui': Object.fromEntries(['AppButton', 'EmptyState', 'LoadingState', 'Notice', 'ScreenHeader', 'IconButton', 'StatusPill'].map(name => [name, name])),
  }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session()); const first = detail();
  const rows = Array.from({ length: 21 }, (_, index) => ({ ...first, id: randomUUID(), status: 'CANCELLED', pendingExpiresAt: null, startAt: new Date(h.now + index * 60000).toISOString(), endAt: new Date(h.now + index * 60000 + 1200000).toISOString() }));
  for (const [index, status] of ['CHECKED_IN', 'COMPLETED', 'EXPIRED'].entries()) rows.push({ ...rows[0], id: randomUUID(), startAt: new Date(h.now + (index + 1) * 86400000).toISOString(), endAt: new Date(h.now + (index + 1) * 86400000 + 1200000).toISOString(), status });
  const render = () => h.render({ navigation }), frame = () => { const tree = render(); h.flush(); return tree; };
  function response(index) {
    const call = h.calls[index], url = new URL(call.url), q = Object.fromEntries(url.searchParams), matching = rows.filter(row => row.startAt >= q.from && row.startAt < q.to);
    if (url.pathname.endsWith('/calendar-summary')) { const groups = new Map(); for (const row of matching) { const key = new Date(Date.parse(row.startAt) + 7 * 3600000).toISOString().slice(0, 10); if (!groups.has(key)) groups.set(key, {}); const values = groups.get(key); values[row.status] = (values[row.status] ?? 0) + 1; } return summary(q, [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, values]) => day(key, values))); }
    const sorted = [...matching].sort((a, b) => b.startAt.localeCompare(a.startAt) || b.id.localeCompare(a.id)), page = +q.page, limit = +q.limit; return { items: sorted.slice((page - 1) * limit, page * limit), total: sorted.length, page, limit, tab: 'all' };
  }
  const reply = (index, body, status = 200, headers = {}) => { if (h.calls[index].responded) throw Error('Already replied'); h.calls[index].responded = true; h.reply(index, body === undefined ? response(index) : body, status, headers); };
  async function ready() { let tree; for (let round = 0; round < 8; round++) { tree = frame(); await settle(); const pending = h.calls.map((call, index) => ({ call, index })).filter(({ call }) => !call.responded); if (!pending.length) return frame(); for (const { index } of pending) reply(index); await settle(); } throw Error('Calendar read loop'); }
  return { h, client, auth, authApi: h.modules['src/api/auth.ts'].authApi, create: h.modules['src/api/recurringCreate.ts']?.recurringCreateApi, single: h.modules['src/api/bookingCreate.ts']?.bookingCreateApi, calendar: h.modules['src/components/AppointmentCalendar.tsx'], state, app, listeners, routes, rows, render, frame, ready, reply, response,
    get logouts() { return logouts; }, emit(value) { app.currentState = value; for (const listener of [...listeners]) listener(value); } };
};
module.exports.all = all; module.exports.settle = settle;
