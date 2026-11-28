const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { restore } = require('../../tools/media/restore-showcase-media.cjs');
const bytes = Buffer.from('TEST ONLY public illustration');
const metadata = () => ({ id: randomUUID(), storage_key: randomUUID() + '.bin', size_bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
const settings = { bucket: 'TEST ONLY', prefix: 'fixtures/' };
function fixture(initial, race = false) {
  let stored = initial; const calls = [];
  return { calls, client: { send: async command => {
    calls.push(command);
    if (command.constructor.name === 'GetObjectCommand') {
      if (!stored) throw Object.assign(Error('Missing'), { name: 'NoSuchKey' });
      return { Body: { transformToByteArray: async () => stored } };
    }
    assert.equal(command.constructor.name, 'PutObjectCommand');
    assert.equal(command.input.IfNoneMatch, '*');
    assert.equal(stored, undefined, 'A matching existing object must never be replaced');
    stored = Buffer.from(command.input.Body);
    if (race) throw Object.assign(Error('Concurrent restore'), { $metadata: { httpStatusCode: 412 } });
    return {};
  } } };
}
test('showcase recovery only restores missing exact bytes and becomes a no-op after verification', async () => {
  const f = fixture(), row = metadata();
  assert.equal(await restore(f.client, settings, row, bytes), 'RESTORED');
  assert.equal(await restore(f.client, settings, row, bytes), 'UNCHANGED');
  assert.equal(f.calls.filter(c => c.constructor.name === 'PutObjectCommand').length, 1);
  assert.ok(f.calls.every(c => c.input.Key === settings.prefix + row.storage_key));
});
test('showcase recovery refuses changed bytes, traversal keys and an existing conflicting object', async () => {
  const empty = fixture();
  await assert.rejects(restore(empty.client, settings, metadata(), Buffer.from('WRONG')));
  await assert.rejects(restore(empty.client, settings, { ...metadata(), storage_key: '../private' }, bytes));
  assert.equal(empty.calls.length, 0);
  const conflict = fixture(Buffer.from('OTHER'));
  await assert.rejects(restore(conflict.client, settings, metadata(), bytes), /refusing replacement/);
  assert.equal(conflict.calls.length, 1);
});
test('a conditional-write race is accepted only after the winning object is verified', async () => {
  const f = fixture(undefined, true);
  assert.equal(await restore(f.client, settings, metadata(), bytes), 'RESTORED');
  assert.equal(f.calls.length, 3);
});
