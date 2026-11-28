const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const { randomUUID } = require('node:crypto');
const file = path.resolve(__dirname, '../../src/branches/branches.service.ts'), moduleSource = { exports: {} };
const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true, emitDecoratorMetadata: false } }).outputText;
vm.runInThisContext('(function(require,module,exports){' + compiled + '\n})', { filename: file })(name => name.startsWith('.') ? {} : require(name), moduleSource, moduleSource.exports);
const { BranchesService } = moduleSource.exports;
function matches(value, where) {
  if (where === null || typeof where !== 'object') return value === where;
  if (value == null) return false;
  if ('contains' in where) return typeof value === 'string' && value.toLowerCase().includes(where.contains.toLowerCase());
  return Object.entries(where).every(([key, rule]) => key === 'AND' ? rule.every(condition => matches(value, condition))
    : key === 'OR' ? rule.some(condition => matches(value, condition)) : key === 'some' ? value.some(item => matches(item, rule)) : matches(value[key], rule));
}
function project(value, select) {
  return Object.fromEntries(Object.entries(select).map(([key, rule]) => [key, rule === true ? value[key] : value[key] == null ? value[key] : project(value[key], rule.select)]));
}
function fixture() {
  const business = { id: randomUUID(), name: 'TEST Beauty', slug: 'test', status: 'APPROVED', deletedAt: null, description: null, contactEmail: null, contactPhone: null, privateNote: 'DO NOT EXPOSE' };
  const district = { id: randomUUID(), name: 'TEST District', code: 'TEST', province: { code: 'HCM' } }, categoryId = randomUUID();
  const rows = Array.from({ length: 101 }, (_, i) => ({ id: randomUUID(), businessId: business.id, business, name: i === 100 ? 'TEST Riverside' : 'TEST Branch ' + i,
    address: 'TEST Address', timezone: 'Asia/Ho_Chi_Minh', status: 'APPROVED', deletedAt: null, districtId: district.id, district, ward: null,
    service_branch: [{ categoryId, status: 'ACTIVE', deletedAt: null, isBookable: true, category: { deletedAt: null } }] }));
  rows.push({ ...rows[100], id: randomUUID(), status: 'PENDING' }, { ...rows[100], id: randomUUID(), district: { ...district, province: { code: 'OTHER' } } },
    { ...rows[100], id: randomUUID(), business: { ...business, status: 'DRAFT' } }, { ...rows[100], id: randomUUID(), deletedAt: new Date() });
  const db = { branch: { findMany: async ({ where, select, skip, take }) => rows.filter(row => matches(row, where)).slice(skip, skip + take).map(row => project(row, select)),
    count: async ({ where }) => rows.filter(row => matches(row, where)).length }, $transaction: (queries, options) => { assert.equal(options.isolationLevel, 'RepeatableRead'); return Promise.all(queries); } };
  return { service: new BranchesService({ client: db }), district, categoryId };
}
test('public branch search paginates all branches and excludes pending, deleted, non-HCM and draft-parent branches', async () => {
  const { service } = fixture();
  const first = await service.publicSearch({ page: 1, limit: 100 }), second = await service.publicSearch({ page: 2, limit: 100 });
  assert.equal(first.total, 101); assert.equal(first.items.length, 100); assert.equal(second.items.length, 1);
  assert.equal(JSON.stringify(first).includes('DO NOT EXPOSE'), false);
});
test('public branch search matches branch or business name and combines category/location on the same branch', async () => {
  const { service, district, categoryId } = fixture();
  const byBranch = await service.publicSearch({ page: 1, limit: 20, search: 'riverside', districtId: district.id, categoryId });
  assert.equal(byBranch.total, 1); assert.equal(byBranch.items[0].name, 'TEST Riverside');
  assert.equal((await service.publicSearch({ page: 1, limit: 20, search: 'beauty' })).total, 101);
  assert.equal((await service.publicSearch({ page: 1, limit: 20, search: 'riverside', districtId: randomUUID() })).total, 0);
  assert.equal((await service.publicSearch({ page: 1, limit: 20, categoryId: randomUUID() })).total, 0);
});
