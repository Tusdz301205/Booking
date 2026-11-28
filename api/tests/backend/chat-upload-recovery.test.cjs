const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');

// Load the real service and error classifier; all persistence, access checks
// and object storage are isolated mocks. No app/bootstrap, DB or R2 client.
function source(relative, mocks = {}) {
  const filename = path.resolve(__dirname, '../../src', relative), module = {exports: {}};
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true, emitDecoratorMetadata: false}}).outputText;
  const localRequire = name => {
    for (const [suffix, value] of Object.entries(mocks)) if (name.endsWith(suffix)) return value;
    return require(name);
  };
  vm.runInThisContext('(function(require,module,exports){' + compiled + '\n})', {filename})(localRequire, module, module.exports);
  return module.exports;
}
const classifier = source('bookings/booking-db-errors.ts');
const metadata = {mimeType: 'image/png', sizeBytes: 4, sha256: 'TEST hash'};

function fixture(modes, {lookup = null, lookupFailure, readOnlyConversation = false} = {}) {
  const failure = Error('TEST commit response lost'), validation = Error('TEST create rejected'), lookupError = Error('TEST lookup failed');
  const retry = Object.assign(Error('TEST serialization rollback'), {code: 'P2034'});
  let writes = 0, lockCalls = 0, creates = 0, readChecks = 0;
  const deleted = [], row = {branch: {deletedAt: readOnlyConversation ? new Date() : null, business: {deletedAt: null}}, customer: {deletedAt: null, user: {isActive: true, deletedAt: null}}};
  const attachment = {id: 'TEST attachment', ...metadata};
  const tx = {chatAttachment: {count: async () => 0, create: async () => {creates++; if (modes[writes - 1] === 'validation') throw validation; return attachment;}}};
  const client = {
    $transaction: async (work, options) => {
      if (options.isolationLevel === 'RepeatableRead') return work(tx);
      writes++;
      if (modes[writes - 1] === 'lock') throw validation;
      const result = await work(tx);
      if (modes[writes - 1] === 'unknown') throw failure;
      if (modes[writes - 1] === 'retry') throw retry;
      return result;
    },
    chatAttachment: {findUnique: async () => {if (lookupFailure) throw lookupError; return lookup; }},
  };
  const {ChatService} = source('chat/chat.service.ts', {
    '/prisma.service.js': {}, '/customer-access.js': {lockSelf: async () => {lockCalls++;}},
    '/booking-db-errors.js': classifier,
    '/chat-access.js': {chatAccess: async () => {readChecks++; return row;}},
    '/media-storage.js': {MEDIA_STORAGE: Symbol('test-storage')},
    '/media-content.js': {inspectMediaContent: () => metadata},
  });
  const service = new ChatService({client}, {put: async () => 'TEST/object.png', discardUncommitted: async (...args) => deleted.push(args)});
  return {failure, validation, retry, deleted, attachment, counts: () => ({writes, lockCalls, creates, readChecks}), upload: () => service.upload({userId: 'TEST user'}, 'customer', 'TEST conversation', {buffer: Buffer.from('TEST'), mimetype: 'image/png'})};
}

test('Unknown COMMIT with a temporarily absent row preserves attachment bytes', async () => {
  const h = fixture(['unknown']);
  await assert.rejects(h.upload(), error => error === h.failure);
  assert.deepEqual(h.deleted, []);
  assert.equal(h.counts().creates, 1);
});

test('Unknown COMMIT with visible metadata returns the recovered attachment after rechecking access', async () => {
  const existing = {id: 'TEST persisted', ...metadata}, h = fixture(['unknown'], {lookup: existing});
  assert.equal(await h.upload(), existing);
  assert.deepEqual(h.deleted, []);
  assert.equal(h.counts().readChecks, 3);
});

test('Failed recovery lookup preserves bytes and the original transaction error', async () => {
  const h = fixture(['unknown'], {lookupFailure: true});
  await assert.rejects(h.upload(), error => error === h.failure);
  assert.deepEqual(h.deleted, []);
});

test('Known callback, authorization and lock failures clean only uncommitted bytes', async () => {
  for (const [modes, options] of [[['validation'], {}], [['lock'], {}], [['success'], {readOnlyConversation: true}]]) {
    const h = fixture(modes, options);
    await assert.rejects(h.upload());
    assert.deepEqual(h.deleted, [['TEST/object.png', 'image/png']]);
  }
});

test('Exhausted explicit serialization rollbacks clean uncommitted bytes after exactly four attempts', async () => {
  const h = fixture(['retry', 'retry', 'retry', 'retry']);
  await assert.rejects(h.upload(), error => error === h.retry);
  assert.equal(h.counts().writes, 4);
  assert.deepEqual(h.deleted, [['TEST/object.png', 'image/png']]);
});

test('A rolled back attempt does not contaminate cleanup or recovery decisions in a later attempt', async () => {
  const known = fixture(['retry', 'validation']);
  await assert.rejects(known.upload(), error => error === known.validation);
  assert.equal(known.deleted.length, 1);
  const unknown = fixture(['retry', 'unknown']);
  await assert.rejects(unknown.upload(), error => error === unknown.failure);
  assert.deepEqual(unknown.deleted, []);
  const success = fixture(['retry', 'success']);
  assert.equal(await success.upload(), success.attachment);
  assert.deepEqual(success.deleted, []);
});
