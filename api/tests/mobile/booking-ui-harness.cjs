const { load } = require('./source-harness.cjs'), { randomUUID } = require('node:crypto');
const { setup: pricingFixture } = require('./price-preview-fixture.cjs');
exports.setup = ({ mode = 'flow', handle, transport, realClock = false, base = 'https://mobile-test.invalid/api/v1', guest = false, intl } = {}) => {
  const f = pricingFixture(), businessId = randomUUID(), staffId = randomUUID(), calls = [], timers = new Map(), nativeListeners = new Set(), backListeners = new Set(), alerts = [], navigations = [], resets = [], roots = new Map();
  let now = Date.parse('2026-10-18T00:00:00.000Z'), sequence = 0, activeRoot, pending = [], disposed = false, late = 0, focused = true, backs = 0, prevented = false, rootRender;
  const business = { id: businessId, name: 'TEST ONLY Salon', slug: 'test-only-salon', description: null, contactEmail: null, contactPhone: null }, branch = { id: f.branchId, businessId, name: 'TEST ONLY Branch', address: 'TEST ONLY address', timezone: 'Asia/Ho_Chi_Minh', district: { id: randomUUID(), code: 'TEST', name: 'TEST ONLY district' } };
  const services = Array.from({ length: 21 }, (_, n) => ({ id: n ? randomUUID() : f.serviceId, branchId: f.branchId, categoryId: f.categoryId, name: n ? 'TEST ONLY Service ' + n : 'TEST ONLY service', description: null, price: '100', durationMinutes: 5, status: 'ACTIVE', isBookable: true, updatedAt: '2026-10-18T00:00:00.000Z' }));
  const variants = Array.from({ length: 21 }, (_, n) => ({ id: n ? randomUUID() : f.variantId, serviceId: f.serviceId, code: 'TEST_' + n, name: 'TEST ONLY Variant ' + n, price: '100', durationMinutes: 5, active: true, deletedAt: null, updatedAt: services[0].updatedAt }));
  const staff = [{ id: staffId, branchId: f.branchId, name: 'TEST ONLY Staff', bio: null, isBookable: true }];
  const combo = { id: f.comboId, branchId: f.branchId, name: 'TEST ONLY Combo', description: null, price: '150', active: true, updatedAt: services[0].updatedAt, members: [{ serviceId: f.serviceId, variantId: null, quantity: 2, sortOrder: 0, service: { name: services[0].name, price: '100', durationMinutes: 5 }, variant: null }], totalUnits: 2, durationMinutes: 10 };
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { nativeListeners.add(listener); return { remove: () => nativeListeners.delete(listener) }; } };
  class Clock extends Date { static now() { return now; } }
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const react = {
    useRef: initial => react.useMemo(() => ({ current: initial }), []),
    useState: initial => { const root = activeRoot, index = root.sti++; if (!(index in root.states)) root.states[index] = typeof initial === 'function' ? initial() : initial; return [root.states[index], value => { if (disposed || !root.active) late++; root.states[index] = typeof value === 'function' ? value(root.states[index]) : value; }]; },
    useMemo: (factory, deps) => { const root = activeRoot, index = root.mi++; if (!same(root.memos[index]?.deps, deps)) root.memos[index] = { deps, value: factory() }; return root.memos[index].value; },
    useEffect: (effect, deps) => { const root = activeRoot, index = root.ei++, old = root.effects[index]; if (!same(old?.deps, deps)) pending.push(() => { if (!root.active) return; old?.cleanup?.(); root.effects[index] = { deps, effect, cleanup: effect() }; }); },
    useSyncExternalStore: (subscribe, getSnapshot) => { const root = activeRoot, index = root.si++, old = root.stores[index]; if (old?.subscribe !== subscribe) pending.push(() => { if (!root.active) return; old?.off?.(); root.stores[index] = { subscribe, off: subscribe(() => { if (disposed || !root.active) late++; }) }; }); return getSnapshot(); },
  };
  const draftStorage=new Map();
  const modules = load(mode === 'deletion' ? 'src/screens/AccountDeletionScreen.tsx' : mode === 'wallet' ? 'src/components/Wallet.tsx' : mode === 'deposit' ? 'src/components/BookingDeposit.tsx' : mode === 'flow' ? 'src/hooks/useBookingFlow.ts' : mode === 'add' ? 'src/screens/AddServiceScreen.tsx' : 'src/screens/BookingScreen.tsx', {
    also: ['src/api/client.ts', 'src/api/auth.ts', 'src/utils/recurringCalendar.ts'], mocks: { react, '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID },
      'expo-secure-store':{WHEN_UNLOCKED_THIS_DEVICE_ONLY:'TEST-PRIVATE',getItemAsync:async key=>draftStorage.get(key)??null,setItemAsync:async(key,value)=>{draftStorage.set(key,value);},deleteItemAsync:async key=>{draftStorage.delete(key);}},
      'react-native': { Platform:{OS:'android'},...Object.fromEntries(['Image', 'Text', 'View', 'ScrollView', 'TouchableOpacity', 'TextInput', 'Pressable', 'ActivityIndicator'].map(name => [name, name])), AppState: app, StyleSheet: { create: value => value }, Alert: { alert: (...args) => alerts.push(args) }, BackHandler: { addEventListener: (_kind, listener) => { backListeners.add(listener); return { remove: () => backListeners.delete(listener) }; } } },
      'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' }, '@expo/vector-icons': { Ionicons: 'Ionicons' },
      '@react-navigation/native': { useIsFocused: () => focused, useNavigation: () => ({navigate:(...args)=>navigations.push(args)}), usePreventRemove: value => { prevented = value; } },
      '../ui': Object.fromEntries(['TextField', 'AppButton', 'EmptyState', 'LoadingState', 'Notice', 'ScreenHeader'].map(name => [name, name])),
    }, globals: { Error, setInterval, clearInterval, ...(intl ? { Intl: intl } : {}), performance: { now: () => realClock ? performance.now() : now }, ...(!realClock ? { Date: Clock, setTimeout: (fn, ms) => { const id = ++sequence; timers.set(id, { at: now + ms, fn }); return id; }, clearTimeout: id => timers.delete(id), setInterval: (fn, ms) => { const id=++sequence;timers.set(id,{at:now+ms,fn,repeat:ms});return id; },clearInterval:id=>timers.delete(id) } : {}),
      fetch: async (url, init) => {
        const route = new URL(url).pathname.replace('/api/v1', ''), call = { url, init, path: route }; calls.push(call);
        if (transport) return transport(url, init);
        if (handle) { const response = await handle(route, init, fixture, call); if (response !== undefined) return response; }
        const q = new URL(url).searchParams, body = init.body ? JSON.parse(init.body) : undefined;
        let data;
        if (/^\/payments\/bookings\/[^/]+\/deposit$/.test(route)) data={role:'CUSTOMER',deposit:null};
        else if (route === '/branches/' + branch.id) data = branch;
        else if (route === '/business/' + business.id + '/detail') data = business;
        else if (route === '/combos/' + combo.id) data = combo;
        else if (route === '/bookings/self-booking-policy') data = { businessId, businessName: business.name, windowDays: 90, lateCancellations: 0, noShows: 0, score: 0, warningLevel: 'NORMAL', acknowledgmentRequired: false, selfBookingAllowed: true, restriction: null };
        else if (route === '/bookings/preview-price') data = fixture.quote(body);
        else if (route === '/bookings/available-slots') data = fixture.slots(body);
        else if (route === '/bookings') data = { id: randomUUID(), bookingCode: 'BB-' + randomUUID(), resultVersion: 1 };
        else if (route === '/recurring/preview') data = fixture.recurrence(body);
        else if (route === '/recurring') data = { id: randomUUID(), resultVersion: 1, occurrences: Array.from({ length: body.occurrenceCount }, (_, ordinal) => ({ ordinal, bookingId: randomUUID() })) };
        else if (route === '/services' || route === '/staff' || route === '/services/categories' || /^\/services\/[^/]+\/variants$/.test(route)) {
          const rows = route === '/services' ? services : route === '/staff' ? staff : route === '/services/categories' ? [{ id: f.categoryId, businessId, name: 'TEST ONLY category', slug: 'test-only' }] : variants.filter(row => row.serviceId === route.split('/')[2]);
          const page = Number(q.get('page')), limit = Number(q.get('limit')); data = { items: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit };
        } else if (route.startsWith('/services/')) data = services.find(row => '/services/' + row.id === route);
        else if (route.startsWith('/staff/')) data = staff.find(row => '/staff/' + row.id === route);
        if (data === undefined) throw Error('Unhandled TEST ONLY fixture route ' + route);
        return new Response(JSON.stringify(data), { status: route === '/bookings' || route === '/recurring' ? 201 : 200 });
      },
    } });
  const fixture = { f, branch, business, services, variants, staff, combo,
    recurrence(body) {
      const starts = modules.modules['src/utils/recurringCalendar.ts'].recurringCalendar({ frequency: body.frequency, startDate: body.startDate, preferredTime: body.preferredTime, occurrenceCount: body.occurrenceCount, ...(body.endDate === undefined ? {} : { endDate: body.endDate }) }).starts;
      const quote = fixture.quote(body), occurrences = Array.from(starts, (startAt, ordinal) => { let cursor = Date.parse(startAt);
        const assignments = quote.items.map(item => { const begin = new Date(cursor).toISOString(); cursor += item.durationSnapshot * 60000; return { selectionOrder: item.selectionOrder, unitOrdinal: item.unitOrdinal, staffId: body.staffId ?? staffId, staffName: staff[0].name, start: begin, end: new Date(cursor).toISOString() }; });
        const { serverNow: _serverNow, durationMinutes: _duration, ...prices } = quote; return { ordinal, startAt, endAt: new Date(cursor).toISOString(), available: true, reasonCode: null, ...prices, assignments };
      });
      return { branchId: body.branchId, timezone: 'Asia/Ho_Chi_Minh', frequency: body.frequency, staffMode: body.staffMode, occurrenceCount: body.occurrenceCount, serverNow: quote.serverNow, customerPolicy: { businessId, windowDays: 90, lateCancellations: 0, noShows: 0, score: 0, warningLevel: 'NORMAL', acknowledgmentRequired: false, selfBookingAllowed: true, restriction: null }, blockingReasons: [], canCreate: true, occurrences, policy: 'ALL_OR_NOTHING', reservation: false };
    },
    quote(body) { let order = 0; const items = [];
      for (const selection of body.selections) {
        if (selection.comboId) { for (let n = 0; n < selection.quantity; n++) items.push(...f.component({ order: order++, quantity: 2, combo: selection.comboId, name: services[0].name, final: '75.00' })); }
        else { const service = services.find(row => row.id === selection.serviceId); for (let n = 0; n < selection.quantity; n++) items.push(f.line({ selectionOrder: order, unitOrdinal: n, serviceId: service.id, serviceNameSnapshot: service.name, variantId: selection.variantId ?? null, variantNameSnapshot: selection.variantId ? variants.find(row => row.id === selection.variantId)?.name : null })); order++; }
      }
      return f.quote(items, { serverNow: new Date(realClock ? Date.now() : now).toISOString() });
    },
    slots(body) { const quote = fixture.quote(body), make = hour => {
      let cursor = Date.parse(body.date + 'T' + hour + ':00:00.000Z'); const start = new Date(cursor).toISOString();
      const assignments = quote.items.map(unit => { const begin = new Date(cursor).toISOString(); cursor += unit.durationSnapshot * 60000; return { selectionOrder: unit.selectionOrder, unitOrdinal: unit.unitOrdinal, staffId, staffName: staff[0].name, start: begin, end: new Date(cursor).toISOString() }; });
      return { start, end: new Date(cursor).toISOString(), staffId, staffName: staff[0].name, assignments };
    }; return { slots: [make('01'), make('02')], serverNow: quote.serverNow, date: body.date, timezone: 'Asia/Ho_Chi_Minh', durationMinutes: quote.durationMinutes, slotStepMinutes: 30 }; },
  };
  const client = modules.modules['src/api/client.ts']; if (!guest) client.replaceApiSession({ accessToken: 'TEST ONLY ACCESS', refreshToken: 'TEST ONLY REFRESH', expiresIn: 900, sessionId: randomUUID(), workspace: 'CUSTOMER', user: { id: randomUUID(), email: 'test@example.invalid', fullName: 'TEST ONLY Customer' }, scopes: [{ role: 'CUSTOMER', businessId: null, branchId: null }] });
  const props = { route: { key: 'TEST ONLY Booking', name: 'Booking', params: { branchId: f.branchId, serviceIds: [f.serviceId] } }, navigation: { navigate: (...args) => navigations.push(args), goBack: () => { backs++; }, getParent: () => ({ navigate: (...args) => navigations.push(args) }) } };
  const initialSource = { stale: false, type: 'stack', key: 'TEST ONLY browse stack', index: 1, routeNames: ['HomeMain', 'Booking', 'AddService'], routes: [{ key: 'TEST ONLY home', name: 'HomeMain' }, props.route] };
  let tabState = { stale: false, type: 'tab', key: 'TEST ONLY customer tabs', index: 0, routeNames: ['DiaDiem', 'TimKiem', 'LichHen', 'TaiKhoan'], history: [{ type: 'route', key: 'TEST ONLY browse tab' }], preloadedRouteKeys: [], routes: [{ key: 'TEST ONLY browse tab', name: 'DiaDiem', state: initialSource }, { key: 'TEST ONLY search tab', name: 'TimKiem' }, { key: 'TEST ONLY appointments tab', name: 'LichHen' }, { key: 'TEST ONLY account tab', name: 'TaiKhoan' }] };
  const tabs = { getState: () => tabState, getParent: () => undefined, navigate: (...args) => navigations.push(args), reset: next => {
    resets.push(next); tabState = next;
    const destination = next.routes[next.index], target = destination.state.routes[destination.state.index];
    navigations.push([destination.name, { screen: target.name, params: target.params }]);
  } };
  props.navigation.getState = () => tabState.routes[0].state;
  props.navigation.getParent = () => tabs;
  function cleanupRoot(root) { root.active = false; for (const store of root.stores) store?.off?.(); for (const effect of root.effects) effect?.cleanup?.(); }
  function run(component, args, key) {
    let root = roots.get(key); if (!root || !root.active || root.component !== component) { if (root?.active) { const previous = root; pending.push(() => cleanupRoot(previous)); } root = { component, states: [], memos: [], effects: [], stores: [], active: true }; roots.set(key, root); }
    root.seen = true; root.active = true; root.sti = root.mi = root.ei = root.si = 0; const before = activeRoot; activeRoot = root; const value = component(...args); activeRoot = before; return value;
  }
  function expand(node, path = 'root') {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map((child, i) => expand(child, path + '/' + (child?.key ?? i)));
    if (typeof node.type === 'function') return expand(run(node.type, [node.props], path + ':' + node.type.name), path);
    return { ...node, props: { ...node.props, children: expand(node.props?.children, path + '/children') } };
  }
  const api = {
    ...fixture, client, auth: modules.modules['src/api/auth.ts'].authApi, calls, timers, props, alerts, navigations, resets, nativeListeners, backListeners,
    get now() { return now; }, get late() { return late; }, get backs() { return backs; }, get prevented() { return prevented; },
    render() { pending = []; for (const root of roots.values()) root.seen = false; const value = mode === 'flow' ? run(modules.entry.useBookingFlow, [props.route.params, focused], 'flow') : expand(run(modules.entry.default, [props], 'screen')); for (const root of roots.values()) if (!root.seen && root.active) pending.push(() => cleanupRoot(root)); rootRender = value; return value; },
    flush() { for (const work of pending.splice(0)) work(); },
    async paint(frames = 10) { let value; for (let n = 0; n < frames; n++) { value = api.render(); api.flush(); for (let k = 0; k < 4; k++) await new Promise(resolve => setImmediate(resolve)); } value = api.render(); api.flush(); return value; },
    emit(state) { app.currentState = state; for (const listener of [...nativeListeners]) listener(state); }, setFocused(value) { focused = value; },
    advance(ms) { const target = now + ms; let loops = 0; for (;;) { const next = [...timers].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; if (++loops > 100) throw Error('Timer loop'); now = next[1].at; timers.delete(next[0]); if(next[1].repeat)timers.set(next[0],{...next[1],at:now+next[1].repeat}); next[1].fn(); } now = target; },
    draftStorage,
    remount(){for(const root of roots.values())cleanupRoot(root);roots.clear();pending=[];disposed=false;},
    dispose() { for (const root of roots.values()) cleanupRoot(root); disposed = true; },
  };
  return api;
};
exports.all = (tree, type, predicate = () => true) => { const values = []; const visit = node => { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(visit); if (node.type === type && predicate(node.props)) values.push(node); visit(node.props?.children); }; visit(tree); return values; };
exports.text = tree => exports.all(tree, 'Text').map(node => { const flat = value => Array.isArray(value) ? value.map(flat).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : ''; return flat(node.props.children); }).join(' ');
