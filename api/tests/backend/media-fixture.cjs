const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { deflateSync } = require('node:zlib');

function png() {
  const crc = bytes => { let c = 0xffffffff; for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; } return (c ^ 0xffffffff) >>> 0; };
  const chunk = (name, data) => { const n = Buffer.from(name), s = Buffer.alloc(4), c = Buffer.alloc(4); s.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([n, data]))); return Buffer.concat([s, n, data, c]); };
  const h = Buffer.alloc(13); h.writeUInt32BE(1); h.writeUInt32BE(1, 4); h[8] = 8; h[9] = 6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', h), chunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0, 255]))), chunk('IEND', Buffer.alloc(0))]);
}
exports.png = png;
exports.pngObjectKey = media => 'images/' + media.storageKey.replace(/\.bin$/, '.png');

exports.mediaSetup = async () => {
  const url=await require('./isolated-db.cjs').isolatedDatabase();
  process.env.DATABASE_URL = url.href;
  process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('hex');
  process.env.JWT_REFRESH_SECRET = randomBytes(48).toString('hex');

  const envNames = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME', 'R2_ENDPOINT', 'R2_KEY_PREFIX'];
  const saved = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
  Object.assign(process.env, {
    R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    R2_ACCESS_KEY_ID: 'TEST_ONLY_ACCESS_KEY',
    R2_SECRET_ACCESS_KEY: 'TEST_ONLY_SECRET_KEY',
    R2_BUCKET_NAME: 'test-bucket',
    R2_ENDPOINT: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
    R2_KEY_PREFIX: 'tests/media',
  });

  // Exercise the real R2 adapter and HTTP routes with an in-memory S3
  // transport, keeping integration tests independent of Cloudflare accounts.
  const { S3Client } = require('@aws-sdk/client-s3');
  const originalSend = S3Client.prototype.send;
  const objects = new Map();
  const r2 = { failGet: false };
  S3Client.prototype.send = async function (command) {
    const key = command.input.Key?.replace(/^tests\/media\//, '');
    switch (command.constructor.name) {
      case 'PutObjectCommand': objects.set(key, Buffer.from(command.input.Body)); return {};
      case 'GetObjectCommand': {
        if (r2.failGet) throw new Error('TEST ONLY R2 outage');
        const bytes = objects.get(key);
        if (!bytes) throw Object.assign(new Error('missing'), { name: 'NoSuchKey' });
        return { Body: { transformToByteArray: async () => bytes } };
      }
      case 'DeleteObjectCommand': objects.delete(key); return {};
      default: throw new Error('Unexpected R2 command in media fixture');
    }
  };

  let app;
  try {
    const { createApp } = await import('../../dist/main.js');
    const { PrismaService } = await import('../../dist/prisma/prisma.service.js');
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    const db = app.get(PrismaService).client, base = await app.getUrl();
    const f = await require('./booking-fixture.cjs').bookingFixture(db, 0);
    const upload = (fields = { purpose: 'RESULT', businessId: f.business.id, branchId: f.branch.id }, token = f.ownerToken, bytes = png(), mime = 'image/png') => {
      const form = new FormData();
      for (const [name, value] of Object.entries(fields)) form.append(name, value);
      if (bytes !== null) form.append('file', new Blob([bytes], { type: mime }), 'TEST ONLY misleading-name.svg');
      return fetch(base + '/api/v1/media/upload', { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: form });
    };
    const get = (id, token = f.ownerToken) => fetch(base + '/api/v1/media/' + id, { headers: { authorization: 'Bearer ' + token } });
    const close = async () => {
      try { await app.close(); }
      finally {
        S3Client.prototype.send = originalSend;
        for (const name of envNames) saved[name] === undefined ? delete process.env[name] : process.env[name] = saved[name];
      }
    };
    return { app, db, url, base, f, objects, r2, upload, get, close };
  } catch (error) {
    if (app) await app.close();
    S3Client.prototype.send = originalSend;
    for (const name of envNames) saved[name] === undefined ? delete process.env[name] : process.env[name] = saved[name];
    throw error;
  }
};
