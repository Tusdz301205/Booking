const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const settings = {
  endpoint: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
  bucket: 'test-bucket',
  prefix: 'development/media',
  accessKeyId: 'TEST_ONLY_ACCESS_KEY',
  secretAccessKey: 'TEST_ONLY_SECRET_KEY',
};

test('R2 storage routes all supported images and PDF uploads, reads and rollback cleanup to typed folders', async () => {
  const { R2MediaStorage } = await import('../../dist/media/media-storage.js');
  const calls = [], bytes = Buffer.from('TEST ONLY R2 bytes');
  const client = { send: async command => {
    calls.push(command);
    if (command.constructor.name === 'GetObjectCommand') return { Body: { transformToByteArray: async () => bytes } };
    return {};
  } };
  const storage = new R2MediaStorage(client, settings);
  for (const [mimeType, folder, extension] of [['image/png', 'images', 'png'], ['image/jpeg', 'images', 'jpg'], ['image/webp', 'images', 'webp'], ['application/pdf', 'pdf', 'pdf']]) {
  calls.length = 0;
  const key = await storage.put(bytes, mimeType);
  assert.match(key, /^[a-f0-9-]{36}\.bin$/);
  const objectKey = settings.prefix + '/' + folder + '/' + key.slice(0, -4) + '.' + extension;
  assert.equal(calls[0].constructor.name, 'PutObjectCommand');
  assert.equal(calls[0].input.Bucket, settings.bucket);
  assert.equal(calls[0].input.Key, objectKey);
  assert.equal(calls[0].input.ContentType, mimeType);
  assert.equal(calls[0].input.ContentLength, bytes.length);
  assert.equal(calls[0].input.Metadata.sha256, createHash('sha256').update(bytes).digest('hex'));
  const expected = { mimeType, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  assert.deepEqual(await storage.get(key, expected), bytes);
  assert.equal(calls[1].input.Range, `bytes=0-${bytes.length}`);
  assert.equal(calls[1].input.Key, objectKey);
  await storage.discardUncommitted(key, mimeType);
  assert.equal(calls[2].constructor.name, 'DeleteObjectCommand');
  assert.equal(calls[2].input.Key, objectKey);
  }
});

test('R2 storage hides remote failures and rejects missing, corrupted, or malicious objects', async () => {
  const { R2MediaStorage } = await import('../../dist/media/media-storage.js');
  const bytes = Buffer.from('TEST ONLY R2 bytes'), expected = { mimeType: 'image/png', sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  const key = '11111111-1111-4111-8111-111111111111.bin';
  let mode = 'missing';
  const client = { send: async () => {
    if (mode === 'missing') throw Object.assign(new Error('SECRET remote detail'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
    if (mode === 'outage') throw new Error('SECRET remote detail');
    return { Body: { transformToByteArray: async () => Buffer.alloc(bytes.length, 1) } };
  } };
  const storage = new R2MediaStorage(client, settings);
  await assert.rejects(storage.get(key, expected), error => error.getStatus() === 404 && !error.message.includes('SECRET'));
  mode = 'corrupt';
  await assert.rejects(storage.get(key, expected), error => error.getStatus() === 404);
  mode = 'outage';
  await assert.rejects(storage.get(key, expected), error => error.getStatus() === 503 && !error.message.includes('SECRET'));
  await assert.rejects(storage.get('../escape', expected), error => error.getStatus() === 404);
  await assert.rejects(storage.discardUncommitted('../escape', 'image/png'), error => error.getStatus() === 404);
});

test('legacy flat objects remain readable with verified size/hash and no write or move', async () => {
  const { R2MediaStorage } = await import('../../dist/media/media-storage.js');
  const key = '11111111-1111-4111-8111-111111111111.bin', legacy = settings.prefix + '/' + key;
  const bytes = Buffer.from('TEST ONLY legacy bytes');
  for (const mimeType of ['image/png', 'image/jpeg', 'image/webp', 'application/pdf']) {
    const calls = [], storage = new R2MediaStorage({ send: async command => {
      calls.push(command); assert.equal(command.constructor.name, 'GetObjectCommand');
      if (command.input.Key !== legacy) throw Object.assign(Error('missing'), { name: 'NoSuchKey' });
      return { Body: { transformToByteArray: async () => bytes } };
    } }, settings);
    const expected = { mimeType, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    assert.deepEqual(await storage.get(key, expected), bytes);
    assert.equal(calls.length, 2); assert.equal(calls[1].input.Key, legacy);
    assert.ok(calls.every(command => command.input.Range === `bytes=0-${bytes.length}`));
  }
});

test('corrupt or unavailable typed objects never fall back to a legacy copy', async () => {
  const { R2MediaStorage } = await import('../../dist/media/media-storage.js');
  const key = '11111111-1111-4111-8111-111111111111.bin', bytes = Buffer.from('TEST ONLY bytes');
  const expected = { mimeType: 'application/pdf', sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  for (const mode of ['corrupt', 'oversized', 'bodyMissing', 'outage']) {
    const calls = [], storage = new R2MediaStorage({ send: async command => {
      calls.push(command);
      if (mode === 'outage') throw Error('TEST ONLY remote outage');
      if (mode === 'bodyMissing') return {};
      return { Body: { transformToByteArray: async () => mode === 'oversized' ? Buffer.alloc(bytes.length + 1) : Buffer.alloc(bytes.length) } };
    } }, settings);
    await assert.rejects(storage.get(key, expected), error => error.getStatus() === (mode === 'outage' ? 503 : 404));
    assert.equal(calls.length, 1);
  }
});

test('unsupported MIME, paths and invalid integrity metadata are rejected before R2 access', async () => {
  const { R2MediaStorage } = await import('../../dist/media/media-storage.js');
  const calls = [], storage = new R2MediaStorage({ send: async command => { calls.push(command); return {}; } }, settings);
  const key = '11111111-1111-4111-8111-111111111111.bin';
  const expected = { mimeType: 'image/png', sizeBytes: 1, sha256: 'a'.repeat(64) };
  for (const mimeType of [undefined, 'image/svg+xml', 'text/html', '../pdf', 'constructor', '__proto__']) {
    await assert.rejects(storage.put(Buffer.from('x'), mimeType), error => error.getStatus() === 503);
    await assert.rejects(storage.get(key, { ...expected, mimeType }), error => error.getStatus() === 404);
    await assert.rejects(storage.discardUncommitted(key, mimeType), error => error.getStatus() === 404);
  }
  for (const value of ['../' + key, 'images/' + key, '%2e%2e/' + key, key + '/extra']) {
    await assert.rejects(storage.get(value, expected), error => error.getStatus() === 404);
    await assert.rejects(storage.discardUncommitted(value, 'image/png'), error => error.getStatus() === 404);
  }
  await assert.rejects(storage.get(key, { ...expected, sha256: 'invalid' }), error => error.getStatus() === 404);
  await assert.rejects(storage.put(Buffer.alloc(0), 'image/png'), error => error.getStatus() === 503);
  assert.equal(calls.length, 0);
});

test('typed folders also work without a configured root prefix', async () => {
  const { R2MediaStorage } = await import('../../dist/media/media-storage.js');
  const calls = [], storage = new R2MediaStorage({ send: async command => { calls.push(command); return {}; } }, { ...settings, prefix: '' });
  const key = await storage.put(Buffer.from('TEST ONLY bytes'), 'application/pdf');
  assert.equal(calls[0].input.Key, 'pdf/' + key.slice(0, -4) + '.pdf');
  await storage.discardUncommitted(key, 'application/pdf');
  assert.equal(calls[1].input.Key, calls[0].input.Key);
});

test('R2 constructor validates endpoint without exposing credentials', async () => {
  const { R2MediaStorage } = await import('../../dist/media/media-storage.js');
  const names = ['R2_ACCOUNT_ID','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','R2_BUCKET_NAME','R2_ENDPOINT','R2_KEY_PREFIX'];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    for (const name of names) delete process.env[name];
    assert.throws(() => new R2MediaStorage(), error => error.getStatus() === 503);
    Object.assign(process.env, {
      R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
      R2_ACCESS_KEY_ID: 'TEST_ONLY_ACCESS_KEY',
      R2_SECRET_ACCESS_KEY: 'TEST_ONLY_SECRET_KEY',
      R2_BUCKET_NAME: 'test-bucket',
      R2_ENDPOINT: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
      R2_KEY_PREFIX: 'development/media',
    });
    assert.ok(new R2MediaStorage() instanceof R2MediaStorage);
    process.env.R2_ENDPOINT += '/test-bucket';
    assert.throws(() => new R2MediaStorage(), error => error.getStatus() === 503);
  } finally {
    for (const name of names) saved[name] === undefined ? delete process.env[name] : process.env[name] = saved[name];
  }
});
