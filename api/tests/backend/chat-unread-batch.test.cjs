const {test} = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const row = (id, customerReadSequence = 1, branchReadSequence = 2) => ({id, branchId: 'TEST branch', branch: {businessId: 'TEST business', name: 'TEST salon'}, customer: {user: {fullName: 'TEST customer'}}, customerReadSequence, branchReadSequence, messages: [], lastMessageAt: null});
const matches = (item, where) => Object.entries(where).every(([key, value]) => key === 'OR' ? value.some(condition => matches(item, condition)) : key === 'sequence' ? item.sequence > value.gt : item[key] === value);
function fixture(rows, messages) {
  const queries = [], actor = {userId: 'TEST user', customerId: 'TEST customer'}, authority = {customerId: actor.customerId};
  const tx = {
    chatConversation: {count: async args => {queries.push(['total', args]); return rows.length;}, findMany: async args => {queries.push(['list', args]); return rows;}},
    chatMessage: {
      count: async args => {queries.push(['unread', args]); return messages.filter(item => matches(item, args.where)).length;},
      groupBy: async args => {queries.push(['group', args]); const counts = new Map(); for (const item of messages.filter(item => matches(item, args.where))) counts.set(item.conversationId, (counts.get(item.conversationId) ?? 0) + 1); return [...counts].map(([conversationId, count]) => ({conversationId, _count: {_all: count}}));},
    },
  };
  const filename = path.resolve(__dirname, '../../src/chat/chat.service.ts'), module = {exports: {}};
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true, emitDecoratorMetadata: false}}).outputText;
  const mocks = {'/prisma.service.js': {}, '/customer-access.js': {}, '/booking-db-errors.js': {}, '/chat-access.js': {chatWhere: async () => authority}, '/media-storage.js': {MEDIA_STORAGE: Symbol('TEST storage')}, '/media-content.js': {}};
  vm.runInThisContext('(function(require,module,exports){' + code + '\n})', {filename})(id => {for (const [suffix, mock] of Object.entries(mocks)) if (id.endsWith(suffix)) return mock; return require(id);}, module, module.exports);
  const service = new module.exports.ChatService({client: {$transaction: async (work, options) => {assert.equal(options.isolationLevel, 'RepeatableRead'); return work(tx);}}}, {});
  return {queries, authority, list: scope => service.list(actor, scope, {page: 2, limit: 20, branchId: 'TEST branch', businessId: 'TEST business'})};
}
const messages = [
  {conversationId: 'A', sequence: 1, fromBranch: true}, {conversationId: 'A', sequence: 2, fromBranch: true},
  {conversationId: 'A', sequence: 3, fromBranch: false}, {conversationId: 'A', sequence: 4, fromBranch: false},
  {conversationId: 'B', sequence: 1, fromBranch: true}, {conversationId: 'B', sequence: 2, fromBranch: false},
  {conversationId: 'outside-page', sequence: 99, fromBranch: true}, {conversationId: 'outside-page', sequence: 100, fromBranch: false},
];

test('Customer unread counts keep per-conversation read cursors and exclude customer messages', async () => {
  const h = fixture([row('A'), row('B', 0, 5), row('C')], messages), result = await h.list('customer');
  assert.deepEqual(result.items.map(item => [item.id, item.unreadCount]), [['A', 1], ['B', 1], ['C', 0]]);
  assert.equal(result.items[0].title, 'TEST salon'); assert.equal(result.page, 2); assert.equal(result.limit, 20);
});
test('Branch unread counts exclude branch messages and respect a different branch read cursor for each conversation', async () => {
  const h = fixture([row('A'), row('B', 0, 5)], messages), result = await h.list('branch');
  assert.deepEqual(result.items.map(item => [item.id, item.unreadCount]), [['A', 2], ['B', 0]]);
  assert.equal(result.items[0].title, 'TEST customer');
});
test('Unread query round trips stay constant for a full twenty-conversation page', async () => {
  const rows = Array.from({length: 20}, (_, i) => row('conversation-' + i, i)), messages = rows.map((item, i) => ({conversationId: item.id, sequence: i + 1, fromBranch: true}));
  const h = fixture(rows, messages), result = await h.list('customer');
  assert.ok(result.items.every(item => item.unreadCount === 1)); assert.equal(h.queries.length, 3);
});
test('Empty chat page avoids an unread query and retains authority plus requested branch/business filters', async () => {
  const h = fixture([], messages), result = await h.list('customer');
  assert.deepEqual(result.items, []); assert.equal(h.queries.length, 2);
  const where = h.queries[1][1].where;
  assert.deepEqual(where.AND, [h.authority, {branchId: 'TEST branch'}, {branch: {businessId: 'TEST business'}}]);
  assert.equal(h.queries[1][1].skip, 20); assert.equal(h.queries[1][1].take, 20);
});
