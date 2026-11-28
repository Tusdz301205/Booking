const { randomUUID } = require('node:crypto'), { harness } = require('./public-resource-harness.cjs');
exports.setup = (options = {}) => {
  const ids = { business: randomUUID(), service: randomUUID(), other: randomUUID(), staff: randomUUID() }, requests = [], state = { count: 21 }, cache = new Map(), fault = { status: null, headers: {} };
  const mocks = { 'react-native': { Text: 'Text', View: 'View', StyleSheet: { create: value => value } }, '../ui': { AppButton: 'AppButton', EmptyState: 'EmptyState', LoadingState: 'LoadingState', RatingPill: 'RatingPill' } };
  function rows(kind, id) {
    const key = kind + id;
    if (!cache.has(key)) cache.set(key, Array.from({ length: 21 }, (_, n) => ({ id: randomUUID(), rating: n % 2 ? 2 : 4, customerName: 'TEST ONLY Customer ' + n, comment: 'TEST ONLY Booking comment ' + n, createdAt: '2026-10-18T18:30:00.000Z',
      itemRatings: (n % 2 ? [3] : [5, 1]).map((rating, unitOrdinal) => ({ rating, comment: 'TEST ONLY Unit comment ' + unitOrdinal, staff: { id: kind === 'staff' ? id : ids.staff, name: 'TEST ONLY actual Staff' },
        service: { serviceId: kind === 'service' ? id : ids.service, serviceNameSnapshot: 'TEST ONLY purchased ' + (id === ids.other ? 'B' : 'A'), variantNameSnapshot: 'TEST ONLY purchased Variant', comboNameSnapshot: 'TEST ONLY purchased Combo', selectionOrder: 0, unitOrdinal } })) })));
    return cache.get(key).slice(0, state.count);
  }
  const h = harness({ entry: 'src/components/DiscoveryReviews.tsx', also: ['src/api/publicReviews.ts'], clock: options.clock ?? true, mocks, transport: async (url, init) => {
    const u = new URL(url), [_, kind, id] = u.pathname.replace('/api/v1/', '').split('/'), q = u.searchParams; requests.push({ kind, id, q, init });
    if (options.handle) { const result = await options.handle(url, init); if (result !== undefined) return result; }
    if (fault.status) { const status = fault.status; fault.status = null; return new Response(JSON.stringify({ message: 'TEST ONLY review error' }), { status, headers: fault.headers }); }
    const filtered = rows(kind, id).filter(item => !q.has('rating') || item.rating === Number(q.get('rating'))), units = filtered.flatMap(item => item.itemRatings), page = Number(q.get('page')), limit = Number(q.get('limit'));
    return new Response(JSON.stringify({ items: filtered.slice((page - 1) * limit, page * limit), total: filtered.length, page, limit, metrics: { reviewCount: filtered.length, overallRatingAverage: filtered.length ? filtered.reduce((sum, r) => sum + r.rating, 0) / filtered.length : null,
      ratedUnitCount: units.length, unitRatingAverage: units.length ? units.reduce((sum, r) => sum + r.rating, 0) / units.length : null } }));
  } });
  const all = (tree, type, predicate = () => true) => { const found = []; function walk(node) { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); if (node.type === type && predicate(node.props)) found.push(node); walk(node.props?.children); } walk(tree); return found; };
  return { h, ids, requests, state, fault, rows, api: h.modules['src/api/publicReviews.ts'].publicReviewsApi, all,
    find: (tree, type, predicate) => all(tree, type, predicate)[0],
    text: tree => all(tree, 'Text').map(node => { const flat = value => Array.isArray(value) ? value.map(flat).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : ''; return flat(node.props.children); }).join(' '),
  };
};
