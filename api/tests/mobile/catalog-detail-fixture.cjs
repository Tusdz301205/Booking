const { randomUUID } = require('node:crypto'), { harness } = require('./public-resource-harness.cjs');
exports.setup = (options = {}) => {
  const business = { id: randomUUID(), name: 'TEST ONLY actual salon', slug: 'test-only', description: null, contactEmail: null, contactPhone: null },
    branch = { id: randomUUID(), businessId: business.id, name: 'TEST ONLY actual branch', address: 'TEST ONLY current address', timezone: 'Asia/Ho_Chi_Minh', district: { id: randomUUID(), code: 'TEST', name: 'TEST ONLY district' } },
    service = { id: randomUUID(), branchId: branch.id, categoryId: randomUUID(), name: 'TEST ONLY Service A', description: null, price: '0', durationMinutes: 5, status: 'ACTIVE', isBookable: true, updatedAt: '2026-10-18T00:00:00.000Z' },
    second = { ...service, id: randomUUID(), name: 'TEST ONLY Service B', price: '999999999999.99' },
    staff = { id: randomUUID(), branchId: branch.id, name: 'TEST ONLY actual Staff', bio: null, isBookable: true };
  const rows = { business, branch, service, second, staff }, fault = { route: null, status: 404, headers: {} };
  const h = harness({ entry: options.entry ?? 'src/hooks/useCatalogDetail.ts', also: ['src/api/catalogDetail.ts', ...(options.also ?? [])], mocks: options.mocks ?? {}, clock: options.clock ?? true, transport: async (url, init) => {
    const route = new URL(url).pathname.replace('/api/v1', '');
    if (options.handle) { const result = await options.handle(route, init, rows, url); if (result !== undefined) return result; }
    if (route === fault.route) { fault.route = null; return new Response(JSON.stringify({ message: 'TEST ONLY fault' }), { status: fault.status, headers: fault.headers }); }
    const target = [[`/services/${service.id}`, service], [`/services/${second.id}`, second], [`/staff/${staff.id}`, staff], [`/branches/${branch.id}`, branch], [`/business/${business.id}/detail`, business]].find(([path]) => path === route);
    if (!target) throw Error('Unexpected public detail route ' + route);
    return new Response(JSON.stringify(target[1]));
  } });
  return { h, rows, fault, api: h.modules['src/api/catalogDetail.ts'].catalogDetailApi };
};
