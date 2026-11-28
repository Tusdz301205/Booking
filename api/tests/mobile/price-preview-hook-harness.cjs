const { harness } = require('./public-resource-harness.cjs');
const { setup } = require('./price-preview-fixture.cjs');
exports.setup = (options = {}) => {
  const f = setup(), listeners = new Set(), historical = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => {
    if (!app.isAvailable) throw Error('Unavailable Native subscription');
    listeners.add(listener); historical.push(listener); return { remove: () => listeners.delete(listener) };
  } };
  const h = harness({ entry: 'src/hooks/usePricePreview.ts', mocks: { 'react-native': { AppState: app, Text: 'Text', View: 'View', StyleSheet: { create: value => value } }, '../ui': Object.fromEntries(['AppButton', 'LoadingState', 'Notice'].map(key => [key, key])) }, ...options });
  let input = f.input, proof = {}, enabled = true;
  const render = () => h.render(input, proof, enabled), frame = () => { const value = render(); h.flush(); return value; };
  return { f, h, app, listeners, historical, render, frame,
    set input(value) { input = value; }, get input() { return input; },
    set proof(value) { proof = value; }, get proof() { return proof; }, set enabled(value) { enabled = value; },
    emit(state) { app.currentState = state; for (const listener of [...listeners]) listener(state); },
  };
};
