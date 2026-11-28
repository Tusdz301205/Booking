const { harness } = require('./public-resource-harness.cjs'), { setup } = require('./booking-availability-fixture.cjs');
exports.setup = (options = {}) => {
  const f = setup(), listeners = new Set(), historical = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { if (!app.isAvailable) throw Error('Unsupported Native subscription'); listeners.add(listener); historical.push(listener); return { remove: () => listeners.delete(listener) }; } };
  const h = harness({ entry: 'src/hooks/useBookingAvailability.ts', mocks: { 'react-native': { AppState: app } }, ...options });
  const props = { input: f.input, quote: f.proof, enabled: true }, render = () => h.render(props.input, props.quote, props.enabled), frame = () => { const view = render(); h.flush(); return view; };
  return { f, h, app, props, listeners, historical, render, frame, emit: state => { app.currentState = state; for (const listener of [...listeners]) listener(state); } };
};
exports.settle = async () => { for (let n = 0; n < 12; n++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
