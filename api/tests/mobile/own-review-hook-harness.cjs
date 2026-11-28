const { harness } = require('./public-resource-harness.cjs'), { booking, review, receipt, session } = require('./own-reviews-fixture.cjs');
const { randomUUID } = require('node:crypto');
exports.setup = ({ guest = false, ...options } = {}) => {
  const row = booking(), listeners = new Set(), historical = []; let parentCurrent = true;
  const app = { currentState: 'active', isAvailable: true, addEventListener: (_kind, listener) => { if (app.isAvailable === false) throw Error('Native subscription unavailable'); listeners.add(listener); historical.push(listener); return { remove: () => listeners.delete(listener) }; } };
  const h = harness({ entry: 'src/hooks/useOwnReview.ts', also: ['src/hooks/useOwnReview.ts', 'src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/bookingCreate.ts', 'src/api/ownReviews.ts', 'src/api/ownReviewCreate.ts'], mocks: { 'react-native': { AppState: app }, 'expo-crypto': { randomUUID } }, ...options });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  const props = { source: undefined, enabled: true }, source = { booking: row, isCurrent: value => parentCurrent && value === props.source?.booking }; props.source = source;
  const render = () => h.renderWith(h.modules['src/hooks/useOwnReview.ts'].useOwnReview, props.source, props.enabled), frame = () => { const view = render(); h.flush(); return view; };
  return { booking: row, source, props, app, h, client, listeners, historical, auth: h.modules['src/api/auth.ts'].authApi, bookingApi: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, create: h.modules['src/api/bookingCreate.ts'].bookingCreateApi, reads: h.modules['src/api/ownReviews.ts'].ownReviewsApi, command: h.modules['src/api/ownReviewCreate.ts'].ownReviewCreateApi,
    render, frame, body: saved => receipt(props.source.booking, saved === true ? review(props.source.booking) : saved ?? null), revokeParent: () => { parentCurrent = false; }, restoreParent: () => { parentCurrent = true; }, emit: state => { app.currentState = state; for (const fn of [...listeners]) fn(state); } };
};
exports.settle = async () => { for (let n = 0; n < 12; n++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
