// Restore only byte-identical, already referenced public showcase illustrations.
// No seed, migration, database write, replacement, or private-media fallback.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Client } = require('pg');
const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const { webPath } = require('../../tests/workspace.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const missing = error => ['NoSuchKey', 'NotFound'].includes(error?.name) || error?.$metadata?.httpStatusCode === 404;

async function inspect(client, settings, media) {
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: settings.bucket, Key: settings.prefix + media.storage_key, Range: `bytes=0-${media.size_bytes}` }));
    if (!object.Body) throw Error('Object body is missing');
    const bytes = Buffer.from(await object.Body.transformToByteArray());
    return bytes.length === media.size_bytes && sha(bytes) === media.sha256 ? 'MATCH' : 'CONFLICT';
  } catch (error) { if (missing(error)) return 'MISSING'; throw error; }
}
async function restore(client, settings, media, bytes) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.bin$/.test(media.storage_key)
    || bytes.length !== media.size_bytes || sha(bytes) !== media.sha256) throw Error('Unverified illustration bytes or key');
  const state = await inspect(client, settings, media);
  if (state === 'MATCH') return 'UNCHANGED';
  if (state !== 'MISSING') throw Error('Existing object differs; refusing replacement');
  try {
    await client.send(new PutObjectCommand({ Bucket: settings.bucket, Key: settings.prefix + media.storage_key, IfNoneMatch: '*',
      Body: bytes, ContentLength: bytes.length, ContentType: 'application/octet-stream', Metadata: { sha256: media.sha256, size: String(bytes.length) } }));
  } catch (error) { if (error?.$metadata?.httpStatusCode !== 412) throw error; }
  if (await inspect(client, settings, media) !== 'MATCH') throw Error('Restored object failed verification');
  return 'RESTORED';
}
async function main(args) {
  const databaseAt = args.indexOf('--database'), expectedDatabase = databaseAt >= 0 ? args[databaseAt + 1] : undefined;
  const rest = args.filter((_, i) => i !== databaseAt && i !== databaseAt + 1);
  if (!expectedDatabase || !/^[a-z0-9_]+$/.test(expectedDatabase) || rest.some(arg => arg !== '--apply')) throw Error('Pass --database with the reviewed local database; default is a read-only preview');
  if (process.env.NODE_ENV === 'production') throw Error('Showcase recovery is forbidden in production');
  const url = new URL(process.env.DATABASE_URL);
  if (decodeURIComponent(url.pathname.slice(1)) !== expectedDatabase || !['localhost', '127.0.0.1', 'host.docker.internal'].includes(url.hostname)) throw Error('Expected the explicitly named local development database');
  const account = process.env.R2_ACCOUNT_ID?.trim(), endpoint = new URL(process.env.R2_ENDPOINT);
  if (!/^[a-f0-9]{32}$/i.test(account || '') || endpoint.href !== `https://${account}.r2.cloudflarestorage.com/`) throw Error('Unexpected R2 endpoint');
  if (!process.env.R2_BUCKET_NAME || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) throw Error('R2 credentials are missing');
  const prefix = (process.env.R2_KEY_PREFIX?.trim() || '').replace(/^\/+|\/+$/g, '');
  if (prefix.split('/').some(part => part === '.' || part === '..')) throw Error('Invalid R2 prefix');
  const settings = { bucket: process.env.R2_BUCKET_NAME, prefix: prefix ? prefix + '/' : '' };
  const assets = new Map(['hair-care', 'nail-care', 'skincare', 'spa-wellness'].map(name => {
    const filename = name + '-editorial-960.webp', bytes = fs.readFileSync(webPath('public/images/beautybook/categories', filename));
    return [sha(bytes), { filename, bytes }];
  }));
  const db = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 });
  let media;
  try {
    await db.connect(); await db.query('BEGIN READ ONLY');
    media = (await db.query("SELECT id,storage_key,size_bytes,sha256 FROM media_files WHERE purpose='PROMOTIONAL' AND visibility='PUBLIC' AND deleted_at IS NULL AND mime_type='image/webp' AND sha256=ANY($1::text[])", [[...assets.keys()]])).rows;
    await db.query('ROLLBACK');
  } finally { await db.end(); }
  const client = new S3Client({ region: 'auto', endpoint: endpoint.href, maxAttempts: 1, requestHandler: { connectionTimeout: 5000, requestTimeout: 10000 },
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY } });
  try {
    const result = [];
    for (const row of media) {
      const asset = assets.get(row.sha256);
      if (asset.bytes.length !== row.size_bytes) throw Error('Database size does not match reviewed illustration');
      result.push({ id: row.id, asset: asset.filename, status: args.includes('--apply') ? await restore(client, settings, row, asset.bytes) : await inspect(client, settings, row) });
    }
    const report = { mode: args.includes('--apply') ? 'APPLY' : 'READ_ONLY', databaseWrites: 0, objects: result };
    const folder = path.resolve(__dirname, '../../.local/mobile-fixes'); fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'showcase-media-recovery.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } finally { client.destroy(); }
}
module.exports = { inspect, restore };
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(JSON.stringify({ error: error.code || error.name, message: error.message?.startsWith('Showcase') || error.message?.startsWith('Expected') ? error.message : 'Media recovery did not complete' })); process.exitCode = 1; });
