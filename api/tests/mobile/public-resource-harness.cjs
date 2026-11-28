const { load } = require('./source-harness.cjs');
exports.harness = ({ clock = true, transport, base = 'https://mobile-test.invalid/api/v1', entry = 'src/hooks/useDiscoveryResource.ts', also = [], mocks = {}, globals = {}, monotonic } = {}) => {
  const states = [], memos = [], effects = [], stores = [], pending = [], timers = new Map(), calls = [], controllers = new Set();
  let sti = 0, mi = 0, ei = 0, si = 0, now = Date.parse('2026-10-18T00:00:00.000Z'), sequence = 0, disposed = false, late = 0, mountRevision = 0, renderRevision = 0, renderedRevision = 0;
  class Clock extends Date { static now() { return now; } }
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const hooks = {
    useRef: initial => hooks.useMemo(() => ({ current: initial }), []),
    useState: initial => { const i = sti++, generation = mountRevision; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], value => { if (disposed || generation !== mountRevision) { late++; return; } const next = typeof value === 'function' ? value(states[i]) : value; if (!Object.is(states[i], next)) { states[i] = next; renderRevision++; } }]; },
    useMemo: (factory, deps) => { const i = mi++; if (!same(memos[i]?.deps, deps)) memos[i] = { deps, value: factory() }; return memos[i].value; },
    useEffect: (effect, deps) => { const i = ei++, old = effects[i]; if (!same(old?.deps, deps)) pending.push(() => { old?.cleanup?.(); effects[i] = { deps, effect, cleanup: effect() }; }); },
    useSyncExternalStore: (subscribe, getSnapshot) => { const i = si++, old = stores[i]; if (old?.subscribe !== subscribe) pending.unshift(() => { old?.off?.(); let snapshot = getSnapshot(); stores[i] = { subscribe, off: subscribe(() => { if (disposed) { late++; return; } const next = getSnapshot(); if (!Object.is(snapshot, next)) { snapshot = next; renderRevision++; } }) }; }); return getSnapshot(); },
  };
  const loaded = load(entry, { also: ['src/context/publicResource.ts', 'src/utils/requestError.ts', 'src/api/catalog.ts', ...also], mocks: { react: hooks, '../config/api': { API_BASE_URL: base }, ...mocks }, globals: {
    Error, performance: { now: monotonic ?? (clock ? () => now : () => performance.now()) }, fetch: (url, init) => transport ? (calls.push({ url, init }), transport(url, init)) : new Promise((resolve, reject) => calls.push({ url, init, resolve, reject })),
    ...(clock ? { Date: Clock, setTimeout: (fn, delay) => { const id = ++sequence; timers.set(id, { at: now + delay, fn }); return id; }, clearTimeout: id => timers.delete(id) } : {}),
    ...globals,
  } });
  const context = loaded.modules['src/context/publicResource.ts'];
  return { calls, timers, context, modules: loaded.modules, ApiError: loaded.modules['src/utils/requestError.ts'].ApiError, catalog: loaded.modules['src/api/catalog.ts'].catalogApi,
    get late() { return late; }, get now() { return now; }, get needsRender() { return renderRevision !== renderedRevision; },
    create(loader, cooldown) { const controller = context.createPublicResource(loader, cooldown); controllers.add(controller); return controller; },
    render(...args) { sti = mi = ei = si = 0; pending.length = 0; return (loaded.entry.useDiscoveryResource ?? loaded.entry.useCatalogDetail ?? loaded.entry.useDetailPages ?? loaded.entry.usePricePreview ?? loaded.entry.useBookingAvailability ?? loaded.entry.useBookingSelection ?? loaded.entry.useRecurringPreview ?? loaded.entry.useBookingResource ?? loaded.entry.useRescheduleSlots ?? loaded.entry.default)(...args); },
    renderWith(fn, ...args) { sti = mi = ei = si = 0; pending.length = 0; renderedRevision = renderRevision; return fn(...args); },
    flush() { for (const work of pending.splice(0)) work(); },
    restart() { for (const state of effects) { state?.cleanup?.(); if (state) state.cleanup = state.effect(); } },
    dispose() { disposed = true; for (const store of stores) store?.off?.(); for (const effect of effects) effect?.cleanup?.(); for (const controller of controllers) controller.stop(); },
    remount() { if (!disposed) throw Error('Dispose the previous mount first'); mountRevision++; disposed = false; states.length = memos.length = effects.length = stores.length = pending.length = 0; controllers.clear(); },
    advance(ms) { const target = now + ms; let count = 0; for (;;) { const entry = [...timers].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0]; if (!entry) break; if (++count > 100) throw Error('Timerloop'); now = entry[1].at; timers.delete(entry[0]); entry[1].fn(); } now = target; },
    reply(index, body, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(body), { status, headers })); },
  };
};
