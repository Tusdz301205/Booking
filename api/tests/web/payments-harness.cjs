const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {load, web} = require('./presentation-harness.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));

async function harness(kind) {
  const state = {user: {id: randomUUID(), sessionId: randomUUID()}, contextRevision: 0};
  const values = [], refs = [], slots = [], effects = [], reads = [], posts = [], intervals = new Map(), events = new Map();
  let visibility = 'visible';
  const doc = {get visibilityState() {return visibility;}, set visibilityState(value) {visibility = value;}, addEventListener: (name, fn) => events.set(name, fn), removeEventListener: name => events.delete(name)};
  let cursor = 0, ref = 0, effect = 0, sequence = 0, generation = 0, updates = 0, changed = 0;
  const props = {bookingId: randomUUID(), onChanged: () => changed++};
  let route = '/wallet';
  const module = await load(path.join(web, `src/components/payments/${kind === 'wallet-screen' ? 'CustomerWallet' : kind === 'wallet' ? 'finance' : 'DepositPanel'}.jsx`), {
    state, api: {api: {
      get: (path, options) => new Promise((resolve, reject) => reads.push({path, options, resolve, reject})),
      post: (path, body, options) => new Promise((resolve, reject) => posts.push({path, body, options, resolve, reject})),
    }},
    sessionGeneration: {captureSessionGeneration: () => generation, isSessionGenerationCurrent: lease => lease === generation},
    globals: {crypto: {randomUUID}, document: doc, window: {addEventListener: (name, fn) => events.set(name, fn), removeEventListener: name => events.delete(name)}, setInterval: fn => {const id = ++sequence; intervals.set(id, fn); return id;}, clearInterval: id => intervals.delete(id)},
    reactOverrides: {
      useState: initial => {const index = cursor++; if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial; return [values[index], value => {updates++; values[index] = typeof value === 'function' ? value(values[index]) : value;}];},
      useRef: initial => refs[ref++] ?? (refs[ref - 1] = {current: initial}),
      useEffect: (fn, deps) => {const index = effect++, previous = slots[index]; if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) effects.push(() => {previous?.cleanup?.(); slots[index] = {deps, cleanup: fn()};});},
    },
  });
  return {
    reads, posts, props, doc, events,
    render() {cursor = ref = effect = 0; return kind === 'wallet-screen' ? module.WalletContents() : kind === 'wallet' ? module.useFinance(route) : module.default(props);},
    async flush() {effects.splice(0).forEach(fn => fn()); await settle();},
    tick() {for (const fn of intervals.values()) fn();},
    async reply(index, data) {reads[index].resolve(data); await settle();},
    switchScope() {if (kind === 'wallet') route = '/wallet?page=2'; else props.bookingId = randomUUID();},
    switchAccount() {generation++; state.user = {id: randomUUID(), sessionId: randomUUID()};},
    get updates() {return updates;}, get changed() {return changed;},
    dispose() {slots.forEach(slot => slot?.cleanup?.());},
  };
}
module.exports = {harness};
