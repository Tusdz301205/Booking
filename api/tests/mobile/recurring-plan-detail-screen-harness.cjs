const { harness } = require('./public-resource-harness.cjs'), { plan, receipt } = require('./recurring-management-fixture.cjs'), { session } = require('./booking-create-harness.cjs'), { randomUUID } = require('node:crypto');
const { all, settle } = require('./history-screen-harness.cjs');
exports.setup = ({ guest = false, commands = false, ...options } = {}) => {
  let logouts = 0;
  const auth = { phase: guest ? 'GUEST' : 'AUTHENTICATED', isLoggedIn: !guest, canRetry: false, error: null, retryRestore: async () => {}, logout: async () => { logouts++; client.clearApiSession(); auth.phase = 'GUEST'; auth.isLoggedIn = false; } }, state = { focused: true }, listeners = new Set(), routes = [], alerts = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; } };
  const navigation = { navigate: (...args) => routes.push(args), goBack: () => routes.push(['BACK']), getParent: () => ({ navigate: (...args) => routes.push(args) }) };
  const h = harness({ entry: 'src/screens/RecurringPlanDetailScreen.tsx', also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/recurringManagement.ts', ...(commands ? ['src/api/recurringCreate.ts', 'src/api/branchBookingRules.ts'] : [])], mocks: {
    'react-native': { AppState: app, Alert: { alert: (...args) => alerts.push(args) }, ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: value => value } },
    '@react-navigation/native': { useIsFocused: () => state.focused }, '../context/AuthContext': { useAuth: () => auth }, 'expo-crypto': { randomUUID }, '@expo/vector-icons': { Ionicons: 'Ionicons' },
    '../ui': Object.fromEntries(['AppButton', 'EmptyState', 'LoadingState', 'Notice', 'ScreenHeader', 'StatusPill', 'TextField'].map(name => [name, name])),
  }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  const row = plan(), route = { params: { id: row.id } }, render = () => h.render({ route, navigation }), frame = () => { const tree = render(); h.flush(); return tree; };
  function response(index) {
    const call = h.calls[index], method = call.init.method ?? 'GET'; if (method === 'GET') return row;
    const pathname = new URL(call.url).pathname;
    if (pathname.includes('/occurrences/')) { const member = row.occurrences.find(item => item.bookingId === pathname.split('/').at(-1)), body = JSON.parse(call.init.body); if (!member || body.expectedVersion !== member.version) throw Error('Invalid fixture occurrence command'); member.status = 'CANCELLED'; member.version++; return { id: member.bookingId, status: member.status, version: member.version }; }
    row.status = method === 'DELETE' ? 'CANCELLED' : JSON.parse(call.init.body).status; row.updatedAt = new Date(h.now).toISOString(); return receipt(row, row.status);
  }
  function reply(index, body, status = 200, headers = {}) { h.calls[index].responded = true; h.reply(index, body === undefined ? response(index) : body, status, headers); }
  async function ready() { for (let round = 0; round < 8; round++) { frame(); await settle(); const pending = h.calls.map((call, index) => ({ call, index })).filter(({ call }) => !call.responded && (call.init.method ?? 'GET') === 'GET'); if (!pending.length) return frame(); for (const { index } of pending) reply(index); await settle(); } throw Error('Plan detail loop'); }
  return { h, client, auth, authApi: h.modules['src/api/auth.ts'].authApi, api: h.modules['src/api/recurringManagement.ts'].recurringManagementApi, create: h.modules['src/api/recurringCreate.ts']?.recurringCreateApi, rulesApi: h.modules['src/api/branchBookingRules.ts']?.branchBookingRulesApi,
    state, app, listeners, routes, alerts, row, route, render, frame, response, reply, ready, get logouts() { return logouts; }, emit(value) { app.currentState = value; for (const listener of [...listeners]) listener(value); } };
};
module.exports.all = all; module.exports.settle = settle;
