const { harness } = require('./public-resource-harness.cjs'), { setup } = require('./promotions-fixture.cjs');
exports.setup = (options = {}) => {
  const fixture = setup({ kind: options.kind ?? 'branch' }), listeners = new Set(), subscriptions = [], services = [], combos = [];
  const app = { isAvailable: true, currentState: 'active', addEventListener: (_kind, listener) => { if (!app.isAvailable) throw Error('Unavailable NativeAppState'); listeners.add(listener); subscriptions.push(listener); return { remove: () => listeners.delete(listener) }; } };
  const state = { rows: Array.from({ length: 21 }, () => fixture.candidate()).sort((a, b) => a.id.localeCompare(b.id)), error: null, clockBad: false, clockOffset: 0, refreshes: 0 };
  let h, start;
  h = harness({ entry: 'src/components/BranchPromotions.tsx', monotonic: () => state.clockBad ? NaN : h.now + state.clockOffset, mocks: {
    'react-native': { AppState: app, Text: 'Text', View: 'View', StyleSheet: { create: value => value } }, '../ui': Object.fromEntries(['AppButton', 'EmptyState', 'LoadingState', 'Notice'].map(key => [key, key])),
  }, transport: async (url, init) => {
    const query = new URL(url).searchParams, page = Number(query.get('page')), limit = Number(query.get('limit'));
    const serverNow = new Date(Date.parse(fixture.serverNow) + h.now - start).toISOString(), rows = state.rows.filter(row => row.startsAt <= serverNow && row.endsAt > serverNow);
    const body = fixture.page(rows.slice((page - 1) * limit, page * limit), { total: rows.length, page, limit, serverNow });
    if (options.handle) { const response = await options.handle(url, init, body, state); if (response !== undefined) return response; }
    if (state.error && (!state.error.page || state.error.page === page)) { const error = state.error; state.error = null; return new Response(JSON.stringify({ message: 'TEST ONLY widget error' }), { status: error.status, headers: error.headers }); }
    return new Response(JSON.stringify(body));
  } }); start = h.now;
  const props = { primary: fixture.primary, enabled: true, onService: id => services.push(id), onCombo: id => combos.push(id), onRefreshPrimary: () => { state.refreshes++; } };
  const all = (tree, type, predicate = () => true) => { const found = []; function walk(node) { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); if (node.type === type && predicate(node.props)) found.push(node); walk(node.props?.children); } walk(tree); return found; };
  return { h, props, fixture, state, app, services, combos, subscriptions, listeners, render: () => h.render(props), emit: value => { app.currentState = value; for (const listener of [...listeners]) listener(value); }, all, find: (tree, type, predicate) => all(tree, type, predicate)[0],
    text: tree => all(tree, 'Text').map(node => { const content = value => Array.isArray(value) ? value.map(content).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : ''; return content(node.props.children); }).join(' '),
  };
};
exports.paint = async f => { let tree; for (let n = 0; n < 3; n++) { tree = f.render(); f.h.flush(); for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); } tree = f.render(); f.h.flush(); return tree; };
