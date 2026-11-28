const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { randomBytes } = require('node:crypto'), { spawnSync } = require('node:child_process'), { Client } = require('pg');
const root = path.resolve(__dirname, '../..');
(async () => {
  const manifestPath = path.resolve(process.argv[2] || ''), output = path.resolve(process.argv[3] || path.join(root, '.local/bugfix-stage3-20261029'));
  assert.ok(manifestPath.startsWith(path.join(root, '.local/logic010-postgres') + path.sep) && path.basename(manifestPath) === 'manifest.json');
  assert.ok(output.startsWith(path.join(root, '.local') + path.sep));
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.prepared, true); assert.ok(!manifest.cleanedAt); assert.match(manifest.database, /^beautybook_logic010_test_[a-z0-9_]+$/);
  process.loadEnvFile(path.join(root, '.env')); const source = new URL(process.env.DATABASE_URL), target = new URL(source.href);
  assert.equal(decodeURIComponent(source.pathname.slice(1)), manifest.sourceDatabase); assert.notEqual(manifest.sourceDatabase, manifest.database);
  target.pathname = '/' + manifest.database;
  const sql = new Client({ connectionString: target.href }); await sql.connect();
  try {
    const proof = (await sql.query("SELECT current_database() name,shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0];
    assert.equal(proof.name, manifest.database); assert.equal(proof.marker, 'logic010:' + manifest.nonce);
  } finally { await sql.end(); }
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(SMTP|GOOGLE|AWS|R2|S3|MINIO|MAIL|PASSWORD_RESET|POSTGRES|DATABASE|TEST_DATABASE|TEST_DB_)/i.test(key)) delete env[key];
  Object.assign(env, { DATABASE_URL: target.href, TEST_DATABASE_URL: target.href, TEST_DB_CONFIRM: manifest.database, TEST_DB_NONCE: manifest.nonce, JWT_ACCESS_SECRET: randomBytes(48).toString('hex'), JWT_REFRESH_SECRET: randomBytes(48).toString('hex'), NODE_ENV: 'test', CHECKPOINT_DISABLE: '1', R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', R2_ACCESS_KEY_ID: 'TEST_ONLY', R2_SECRET_ACCESS_KEY: 'TEST_ONLY', R2_BUCKET_NAME: 'test-only', R2_ENDPOINT: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com' });
  fs.mkdirSync(output, { recursive: true });
  const files = ['public-promotion-adapter', 'public-promotion-postgres', 'promotion-codes', 'promotion-pricing', 'combo-premium'].map(file => 'tests/backend/' + file + '.test.cjs');
  for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), file);
  const result = spawnSync(process.execPath, ['--test', ...files], { cwd: root, env, encoding: 'utf8', timeout: 150000 });
  let log = (result.stdout || '') + '\n' + (result.stderr || '');
  for (const secret of [target.href, source.href, source.password, decodeURIComponent(source.password)]) if (secret) log = log.replaceAll(secret, '[REDACTED]');
  const logPath = path.join(output, 'regression.log');
  if (fs.existsSync(logPath)) fs.renameSync(logPath, path.join(output, 'regression-previous-' + randomBytes(4).toString('hex') + '.log'));
  fs.writeFileSync(logPath, log);
  console.log(log); assert.equal(result.status, 0, 'Regression failed; inspect regression.log');
})().catch(error => { console.error(error.code || 'STAGE3_REGRESSION_FAILED'); process.exitCode = 1; });
