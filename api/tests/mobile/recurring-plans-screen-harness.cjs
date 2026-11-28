const { harness } = require('./public-resource-harness.cjs'), { plan } = require('./recurring-management-fixture.cjs'), { session } = require('./booking-create-harness.cjs'), { randomUUID } = require('node:crypto');
const { all, settle } = require('./history-screen-harness.cjs');
exports.setup = ({ guest = false, commands = false, ...options } = {}) => {
  let logouts = 0;
  const auth = { phase: guest ? 'GUEST' : 'AUTHENTICATED', isLoggedIn: !guest, canRetry: false, error: null, retryRestore: async () => {}, logout: async () => { logouts++; client.clearApiSession(); auth.phase = 'GUEST'; auth.isLoggedIn = false; } }, state = { focused: true }, listeners = new Set(), routes = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } };
  const navigation = { navigate: (...args) => routes.push(args), goBack: () => routes.push(['BACK']), getParent: () => ({ navigate: (...args) => routes.push(args) }) };
  const h = harness({ entry: 'src/screens/RecurringPlansScreen.tsx', also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/recurringManagement.ts', ...(commands ? ['src/api/recurringCreate.ts'] : [])], mocks: {
    'react-native': { AppState: app, Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: value => value } },
    '@react-navigation/native': { useIsFocused: () => state.focused }, '../context/AuthContext': { useAuth: () => auth }, 'expo-crypto': { randomUUID }, '@expo/vector-icons': { Ionicons: 'Ionicons' },
    '../ui': Object.fromEntries(['AppButton', 'EmptyState', 'LoadingState', 'Notice', 'ScreenHeader', 'Segmented', 'StatusPill'].map(name => [name, name])),
  }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  const first = plan(), rows = Array.from({ length: 21 }, (_, index) => ({ ...first, id: randomUUID(), status: index === 20 ? 'CANCELLED' : index === 19 ? 'PAUSED' : 'ACTIVE', branch: { ...first.branch, name: 'TEST ONLY Branch ' + index } }));
  const render = () => require('./expand-booking-ui.cjs').expand(h.render({ navigation })), frame = () => { const tree = render(); h.flush(); return tree; };
  function response(index) {
    const q = new URL(h.calls[index].url).searchParams, page = +q.get('page'), limit = +q.get('limit');
    const sorted = rows.filter(row => !q.has('status') || q.get('status') === row.status).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return { items: sorted.slice((page - 1) * limit, page * limit), total: sorted.length, page, limit };
  }
  function reply(index, body = response(index), status = 200, headers = {}) { h.calls[index].responded = true; h.reply(index, body, status, headers); }
  async function ready() { for (let round = 0; round < 8; round++) { frame(); await settle(); const pending = h.calls.map((call, index) => ({ call, index })).filter(({ call }) => !call.responded); if (!pending.length) return frame(); for (const { index } of pending) reply(index); await settle(); } throw Error('Plan list loop'); }
  return { h, client, auth, authApi: h.modules['src/api/auth.ts'].authApi, api: h.modules['src/api/recurringManagement.ts'].recurringManagementApi, create: h.modules['src/api/recurringCreate.ts']?.recurringCreateApi,
    state, app, listeners, routes, rows, render, frame, response, reply, ready, get logouts() { return logouts; }, emit(value) { app.currentState = value; for (const listener of [...listeners]) listener(value); } };
};
module.exports.all = all; module.exports.settle = settle;
