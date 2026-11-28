const { test } = require('node:test'), assert = require('node:assert/strict'), { Client } = require('pg');
const { createHash } = require('node:crypto');
const { bookingFixture } = require('./booking-fixture.cjs'), { png, pngObjectKey } = require('./media-fixture.cjs');

test('Patched upload stack: real API/SQL and private in-memory storage', { skip: !process.env.TEST_DATABASE_URL, timeout: 45000 }, async t => {
  const url = new URL(process.env.TEST_DATABASE_URL), name = decodeURIComponent(url.pathname.slice(1));
  assert.match(name, /^beautybook_logic010_test_[a-z0-9_]+$/); assert.equal(process.env.TEST_DB_CONFIRM, name); assert.equal(process.env.DATABASE_URL, url.href);
  for (const key of Object.keys(process.env)) assert.ok(!/^(SMTP_|GOOGLE_|AWS_|R2_|S3_)/.test(key));
  const sql = new Client({ connectionString: url.href }); await sql.connect();
  assert.equal((await sql.query('SELECT current_database() name')).rows[0].name, name);
  assert.match((await sql.query("SELECT shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0].marker, /^logic010:[a-f0-9-]{36}$/);
  const { S3Client } = require('@aws-sdk/client-s3'), originalSend = S3Client.prototype.send, objects = new Map();
  Object.assign(process.env, { R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', R2_ACCESS_KEY_ID: 'TEST_ONLY', R2_SECRET_ACCESS_KEY: 'TEST_ONLY', R2_BUCKET_NAME: 'test-only', R2_ENDPOINT: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com', R2_KEY_PREFIX: 'stage2-test' });
  S3Client.prototype.send = async command => {
    const key = command.input.Key;
    switch (command.constructor.name) {
      case 'PutObjectCommand': objects.set(key, Buffer.from(command.input.Body)); return {};
      case 'GetObjectCommand': return { Body: { transformToByteArray: async () => objects.get(key) } };
      case 'DeleteObjectCommand': objects.delete(key); return {};
      default: throw Error('External transport forbidden');
    }
  };
  require('@nestjs/common').Logger.overrideLogger(false);
  let app;
  try {
    const { createApp } = await import('../../dist/main.js'), { PrismaService } = await import('../../dist/prisma/prisma.service.js');
    app = await createApp(); await app.listen(0, '127.0.0.1');
    const db = app.get(PrismaService).client, base = await app.getUrl(), f = await bookingFixture(db, 1), foreign = await bookingFixture(db, 1);
    const upload = (fields, bytes = png(), mime = 'image/png', token = f.ownerToken) => {
      const form = new FormData(); for (const [k, v] of Object.entries(fields)) form.append(k, v);
      if (bytes !== null) form.append('file', new Blob([bytes], { type: mime }), 'TEST_ONLY_FILE');
      return fetch(base + '/api/v1/media/upload', { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: form });
    };
    const scope = { purpose: 'PROMOTIONAL', businessId: f.business.id, branchId: f.branch.id };
    const state = async () => ({ objects: objects.size, media: await db.mediaFile.count({ where: { uploaderId: f.ownerUser.id } }), audit: await db.auditLog.count({ where: { actorId: f.ownerUser.id, action: 'MEDIA_UPLOAD' } }) });
    await t.test('PNG bytes, hash, private scope and response fields are preserved', async () => {
      const r = await upload(scope); assert.equal(r.status, 201, await r.clone().text()); const media = await r.json();
      assert.deepEqual(Object.keys(media).sort(), ['id', 'purpose', 'mimeType', 'sizeBytes', 'visibility', 'businessId', 'branchId'].sort());
      assert.equal(media.visibility, 'PRIVATE'); assert.equal(media.sizeBytes, png().length);
      const stored = await db.mediaFile.findUniqueOrThrow({ where: { id: media.id } });
      assert.equal(stored.sha256, createHash('sha256').update(png()).digest('hex')); assert.deepEqual(objects.get('stage2-test/' + pngObjectKey(stored)), png());
      assert.equal((await fetch(base + '/api/v1/media/public/' + media.id)).status, 404);
      const read = await fetch(base + '/api/v1/media/' + media.id + '/content', { headers: { authorization: 'Bearer ' + f.ownerToken } });
      assert.equal(read.status, 200); assert.deepEqual(Buffer.from(await read.arrayBuffer()), png());
    });
    await t.test('legal PDF stays private and uploads without changing registration data', async () => {
      const r = await upload({ purpose: 'LEGAL_DOCUMENT', businessId: f.business.id }, Buffer.from('%PDF-1.7\nTEST ONLY\n%%EOF\n'), 'application/pdf');
      assert.equal(r.status, 201, await r.clone().text()); const media = await r.json(); assert.equal(media.visibility, 'PRIVATE'); assert.equal(media.mimeType, 'application/pdf');
      assert.equal((await fetch(base + '/api/v1/media/public/' + media.id)).status, 404);
      assert.equal((await db.business.findUniqueOrThrow({ where: { id: f.business.id } })).status, 'APPROVED');
    });
    await t.test('invalid MIME, corrupt bytes, missing file, unknown/nested fields and oversized file never persist', async () => {
      const before = await state();
      for (const [fields, bytes, mime, expected] of [
        [scope, png(), 'image/jpeg', 400], [scope, Buffer.from('<svg/>'), 'image/png', 400],
        [scope, null, 'image/png', 400], [{ ...scope, visibility: 'PUBLIC' }, png(), 'image/png', 400],
        [{ ...scope, 'x[2147483647]': 'PRIVATE-TEST-MARKER' }, png(), 'image/png', 400],
        [scope, Buffer.alloc(10 * 1024 * 1024 + 1), 'image/png', 413],
      ]) {
        const r = await upload(fields, bytes, mime), text = await r.text(); assert.equal(r.status, expected, text);
        const error = JSON.parse(text); assert.match(error.requestId, /^[a-f0-9-]{36}$/); assert.ok(!text.includes('PRIVATE-TEST-MARKER'));
        assert.deepEqual(await state(), before);
      }
    });
    await t.test('cross-tenant and revoked credentials still fail before file storage', async () => {
      const before = await state();
      assert.equal((await upload({ purpose: 'PROMOTIONAL', businessId: foreign.business.id })).status, 404);
      await db.userSession.update({ where: { id: f.ownerSession.id }, data: { revokedAt: new Date() } });
      assert.equal((await upload(scope)).status, 401); assert.deepEqual(await state(), before);
    });
  } finally {
    if (app) await app.close(); await sql.end(); S3Client.prototype.send = originalSend;
  }
});
