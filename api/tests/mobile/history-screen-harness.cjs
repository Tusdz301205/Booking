const { harness } = require('./public-resource-harness.cjs'), { detail } = require('./booking-history-fixture.cjs'), { counts } = require('./booking-stats-fixture.cjs'), { session } = require('./booking-create-harness.cjs'), { randomUUID } = require('node:crypto');
function all(node, match) { if (!node || typeof node !== 'object') return []; if (Array.isArray(node)) return node.flatMap(value => all(value, match)); return [...(match(node) ? [node] : []), ...['children', 'right', 'refreshControl', 'footer'].flatMap(key => all(node.props?.[key], match))]; }
const settle = async () => { for (let index = 0; index < 12; index++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
exports.setup = ({ guest = false, commands = false, ...options } = {}) => {
  let logouts = 0;
  const auth = { phase: guest ? 'GUEST' : 'AUTHENTICATED', isLoggedIn: !guest, canRetry: false, error: null, retryRestore: async () => {}, logout: async () => { logouts++; client.clearApiSession(); auth.phase = 'GUEST'; auth.isLoggedIn = false; } }, state = { focused: true }, listeners = new Set(), routes = [], links = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } };
  const navigation = { navigate: (...args) => routes.push(args), getParent: () => ({ navigate: (...args) => routes.push(args) }) };
  const h = harness({ entry: 'src/screens/LichHenScreen.tsx', also: ['src/api/client.ts', 'src/api/auth.ts', ...(commands ? ['src/api/recurringCreate.ts'] : [])], mocks: {
    'react-native': { AppState: app, Linking: { openURL: async url => links.push(url) }, Pressable: 'Pressable', RefreshControl: 'RefreshControl', ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Ionicons' }, '@react-navigation/native': { useIsFocused: () => state.focused }, '../context/AuthContext': { useAuth: () => auth },
    'expo-crypto': { randomUUID },
    '../ui': Object.fromEntries(['AppButton', 'BrandGradient', 'EmptyState', 'LoadingState', 'Notice', 'ScreenHeader', 'Segmented', 'StatusPill'].map(name => [name, name])),
    '../components/SelectListSheet': { __esModule: true, default: 'SelectListSheet' },
  }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  const first = detail(), rows = Array.from({ length: 21 }, (_, index) => ({ ...first, id: randomUUID(), startAt: new Date(Date.parse(first.startAt) + index * 86400000).toISOString(), endAt: new Date(Date.parse(first.endAt) + index * 86400000).toISOString() }));
  const render = () => require('./expand-booking-ui.cjs').expand(h.render({ navigation })), frame = () => { const tree = render(); h.flush(); return tree; };
  function response(index) {
    const call = h.calls[index], url = new URL(call.url), q = Object.fromEntries(url.searchParams), matching = rows.filter(row => (!q.from || row.startAt >= q.from && row.startAt < q.to) && (!q.status || row.status === q.status) && (!q.branchId || row.branch.id === q.branchId) && (!url.pathname.endsWith('/bookings/mine') || q.tab !== 'upcoming' || ['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(row.status)));
    if (url.pathname.endsWith('/booking-stats')) { const values = {}; for (const row of matching) values[row.status] = (values[row.status] ?? 0) + 1; return counts(q, values); }
    const sorted = [...matching].sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id)); if (q.tab !== 'upcoming') sorted.reverse();
    const page = +q.page, limit = +q.limit; return { items: sorted.slice((page - 1) * limit, page * limit), total: sorted.length, page, limit, tab: q.tab };
  }
  return { h, client, auth, authApi: h.modules['src/api/auth.ts'].authApi, create: h.modules['src/api/recurringCreate.ts']?.recurringCreateApi, state, app, listeners, routes, links, rows, render, frame, response,
    get logouts() { return logouts; },
    reply(index, body = response(index), status = 200, headers = {}) { h.reply(index, body, status, headers); },
    emit(value) { app.currentState = value; for (const listener of [...listeners]) listener(value); } };
};
module.exports.all = all; module.exports.settle = settle;
