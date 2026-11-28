const { harness } = require('./public-resource-harness.cjs'), { setup: fixture } = require('./recurring-preview-fixture.cjs');
const { session } = require('./booking-create-harness.cjs');
exports.setup = ({ guest = false, ...options } = {}) => {
  const f = fixture({ guest: true }), listeners = new Set(), historical = [];
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { listeners.add(listener); historical.push(listener); return { remove: () => listeners.delete(listener) }; } };
  const h = harness({ entry: 'src/hooks/useRecurringPreview.ts', also: ['src/api/client.ts', 'src/api/auth.ts'], mocks: { 'react-native': { AppState: app } }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  const props = { input: f.input, businessId: f.businessId, proof: {}, enabled: true }, render = () => h.render(props.input, props.businessId, props.proof, props.enabled), frame = () => { const value = render(); h.flush(); return value; };
  const body = () => { const page = f.page(props.input); page.branchId = props.input.branchId; page.customerPolicy.businessId = props.businessId; return page; };
  return { f, h, app, listeners, historical, props, client, auth: h.modules['src/api/auth.ts'].authApi, render, frame, body,
    emit(state) { app.currentState = state; for (const listener of [...listeners]) listener(state); } };
};
