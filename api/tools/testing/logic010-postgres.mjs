import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url), compatibilityBoundary = '20261027000000_branch_change_review';
const prefix = /^beautybook_logic010_test_[a-z0-9_]+$/;
const quote = value => { assert.match(value, /^[a-z_][a-z0-9_]*$/); return '"' + value + '"'; };
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const mode = process.argv[2];
assert.ok(['--prepare', '--test', '--cleanup'].includes(mode), 'Choose --prepare, --test <manifest>, or --cleanup <manifest>');
if(!process.env.GLOWME_TEST_SOURCE_URL)process.loadEnvFile(path.join(root, '.env'));
const source = new URL(process.env.GLOWME_TEST_SOURCE_URL ?? process.env.DATABASE_URL ?? '');
assert.ok(['postgresql:', 'postgres:'].includes(source.protocol));
const sourceName = decodeURIComponent(source.pathname.slice(1));
assert.ok(sourceName && sourceName !== 'postgres' && !prefix.test(sourceName), 'Source must be a separate application database');
const urlFor = name => { const url = new URL(source); url.pathname = '/' + name; for (const key of ['schema', 'database', 'dbname']) url.searchParams.delete(key); return url.href; };
const connect = async url => {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000, query_timeout: 30000, application_name: 'beautybook_logic010_isolated' });
  await client.connect();
  try { assert.equal((await client.query('SELECT current_database() AS name')).rows[0].name, decodeURIComponent(new URL(url).pathname.slice(1)), 'Database identity mismatch'); }
  catch (error) { await client.end(); throw error; }
  return client;
};
const redact = text => {
  let safe = String(text ?? '');
  for (const value of [source.href, source.password, decodeURIComponent(source.password)]) if (value) safe = safe.replaceAll(value, '[REDACTED]');
  return safe.replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, '[DATABASE_URL]');
};

async function fingerprint(client, omitSnapshot = false) {
  const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(row => row.tablename);
  const data = {};
  for (const table of tables) {
    const json = omitSnapshot && table === 'service_categories' ? "to_jsonb(t)-'cover_media_id'" : omitSnapshot && table === 'bookings' ? "to_jsonb(t)-'branch_location_snapshot'" : omitSnapshot && ['branches','businesses'].includes(table) ? "to_jsonb(t)-'province_code'-'province_name'-'ward_code'-'ward_name'-'address_detail'" : 'to_jsonb(t)';
    data[table] = (await client.query(`SELECT count(*)::int AS rows, md5(coalesce(string_agg(md5((${json})::text),'' ORDER BY (${json})::text),'')) AS hash FROM public.${quote(table)} t`)).rows[0];
  }
  return data;
}
async function sourceState() {
  const client = await connect(source.href);
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.equal((await client.query("SELECT current_setting('transaction_read_only') AS value")).rows[0].value, 'on');
    const data = await fingerprint(client);
    const schema = (await client.query("SELECT c.relname,a.attname,format_type(a.atttypid,a.atttypmod) AS type FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum")).rows;
    await client.query('ROLLBACK');
    return { dataHash: digest(data), schemaHash: digest(schema), counts: Object.fromEntries(Object.entries(data).map(([name, value]) => [name, value.rows])) };
  } finally { await client.end(); }
}
async function invariants(client) {
  return {
    triggers: (await client.query("SELECT c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname")).rows,
    functions: (await client.query("SELECT p.proname,pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'mvp48_%' ORDER BY p.proname")).rows,
    constraints: (await client.query("SELECT c.relname,k.conname,k.contype,pg_get_constraintdef(k.oid) AS definition FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY c.relname,k.conname")).rows,
    indexes: (await client.query("SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname")).rows,
  };
}
const removedIndexes = new Map([["customer_profiles_user_id_idx","customer_profiles_user_id_key"],["business_owner_profiles_user_id_idx","business_owner_profiles_user_id_key"],["branch_booking_policies_branch_id_idx","branch_booking_policies_branch_id_key"],["booking_contacts_booking_id_idx","booking_contacts_booking_id_key"],["reviews_booking_id_idx","reviews_booking_id_key"],["review_service_ratings_booking_service_id_idx","review_service_ratings_booking_service_id_key"],["notification_outboxs_notification_id_idx","notification_outboxs_notification_id_key"],["booking_violation_events_source_request_id_idx","booking_violation_events_source_request_id_key"],["customer_booking_policies_trigger_event_id_idx","customer_booking_policies_trigger_event_id_key"]]);
function assertExistingInvariants(before, after) {
  for (const group of Object.keys(before)) for (const item of before[group]) {
    const key = group === 'triggers' ? 'tgname' : group === 'functions' ? 'proname' : group === 'constraints' ? 'conname' : 'indexname';
    if(group==='indexes' && removedIndexes.has(item.indexname)) {
      assert.ok(after.indexes.some(row=>row.indexname===removedIndexes.get(item.indexname)&&row.tablename===item.tablename&&/^CREATE UNIQUE INDEX /.test(row.indexdef)), 'Missing replacement unique index: '+item.indexname);
      continue;
    }
    assert.deepEqual(after[group].find(row => row[key] === item[key] && (!item.relname || row.relname === item.relname)), item, 'Existing invariant changed: ' + item[key]);
  }
}
function cleanEnvironment(testUrl, name) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(GLOWME_(?:PAYMENT_MODE|WALLET_|SEPAY_TEST_TOPUP)|WALLET_|DIRECT_DEPOSIT|SEPAY|PUSH_|FCM_|SMTP|GOOGLE|AWS|R2|S3|MINIO|MAIL|PASSWORD_RESET|POSTGRES|DATABASE|TEST_DATABASE)/i.test(key)) delete env[key];
  return { ...env, DATABASE_URL: testUrl, TEST_DATABASE_URL: testUrl, TEST_DB_CONFIRM: name, JWT_ACCESS_SECRET: randomBytes(48).toString('hex'), JWT_REFRESH_SECRET: randomBytes(48).toString('hex'), CHECKPOINT_DISABLE: '1', NODE_ENV: 'test' };
}
function config(runDir, migrationsDir) {
  const name = path.join(runDir, path.basename(migrationsDir) + '.config.ts');
  fs.writeFileSync(name, "import { defineConfig } from 'prisma/config';\nexport default defineConfig({schema:" + JSON.stringify(path.join(root, 'prisma/schema.prisma')) + ',migrations:{path:' + JSON.stringify(migrationsDir) + '},datasource:{url:process.env.TEST_DATABASE_URL!}});\n');
  return name;
}
function migrate(runDir, migrationsDir, env) {
  const result = spawnSync(process.execPath, [path.join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--config', config(runDir, migrationsDir)], { cwd: root, env, encoding: 'utf8', timeout: 90000 });
  const log = redact((result.stdout ?? '') + '\n' + (result.stderr ?? ''));
  fs.writeFileSync(path.join(runDir, path.basename(migrationsDir) + '.log'), log);
  assert.equal(result.status, 0, 'Isolated migrate deploy failed; see sanitized log. ' + redact(result.error?.message));
}
async function insert(client, table, fields) {
  const data = { ...fields, updated_at: new Date() }, keys = Object.keys(data);
  return (await client.query(`INSERT INTO ${quote(table)} (${keys.map(quote).join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, keys.map(key => data[key]))).rows[0];
}
async function legacyFixture(client) {
  const h = { insert, randomUUID }, { seed, booking, transition } = require(path.join(root, 'tests/db/booking-fixtures.cjs'));
  await client.query('BEGIN');
  try {
    const f = await seed(client, h);
    const completed = await booking(client, h, f);
    for (const status of ['CONFIRMED', 'CHECKED_IN', 'COMPLETED']) await transition(client, h, f, completed, status);
    const pending = await booking(client, h, f, { items: [{ start: 60, end: 90 }] });
    await client.query('SET CONSTRAINTS ALL IMMEDIATE'); await client.query('COMMIT');
    return { completedId: completed.parent.id, pendingId: pending.parent.id, branchId: f.branchA.id };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
}
async function verifyTest(manifest) {
  assert.match(manifest.database, prefix);
  assert.notEqual(manifest.database, sourceName);
  const client = await connect(urlFor(manifest.database));
  try {
    assert.equal((await client.query('SELECT current_database() AS name')).rows[0].name, manifest.database);
    assert.equal((await client.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0]?.marker, 'logic010:' + manifest.nonce);
  } finally { await client.end(); }
}

const artifactRoot = path.join(root, '.local/logic010-postgres');
let manifest, manifestPath;
try {
  if (mode === '--prepare') {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).replaceAll('-', '');
    const name = 'beautybook_logic010_test_' + day + '_' + randomBytes(4).toString('hex');
    assert.match(name, prefix); assert.ok(name.length <= 63); assert.notEqual(name, sourceName);
    const runDir = path.join(artifactRoot, name); fs.mkdirSync(runDir, { recursive: true });
    manifestPath = path.join(runDir, 'manifest.json');
    manifest = { database: name, nonce: randomUUID(), sourceDatabase: sourceName, prepared: false, createdAt: new Date().toISOString(), sourceBefore: await sourceState() };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    const admin = await connect(urlFor('postgres'));
    try {
      assert.equal((await admin.query('SELECT current_database() AS name')).rows[0].name, 'postgres');
      assert.equal((await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [name])).rowCount, 0, 'Never reuse an existing database');
      await admin.query('CREATE DATABASE ' + quote(name) + ' TEMPLATE template0');
      assert.match(manifest.nonce, /^[a-f0-9-]{36}$/);
      await admin.query('COMMENT ON DATABASE ' + quote(name) + " IS 'logic010:" + manifest.nonce + "'");
    } finally { await admin.end(); }
    const testUrl = urlFor(name), env = cleanEnvironment(testUrl, name);
    let client;
    const migrations = path.join(root, 'prisma/migrations'), names = fs.readdirSync(migrations).filter(name => fs.existsSync(path.join(migrations, name, 'migration.sql'))).sort();
    assert.ok(names.includes(compatibilityBoundary), 'Legacy migration boundary must exist');
    assert.ok(names.every(name=>/^\d{12}(?:\d{2})?_[a-z0-9_]+$/.test(name)), 'Invalid migration directory');
    const baseline = path.join(runDir, 'baseline-migrations'); fs.mkdirSync(baseline);
    for (const name of names.filter(name => name < compatibilityBoundary)) { fs.mkdirSync(path.join(baseline, name)); fs.copyFileSync(path.join(migrations, name, 'migration.sql'), path.join(baseline, name, 'migration.sql')); }
    fs.copyFileSync(path.join(migrations, 'migration_lock.toml'), path.join(baseline, 'migration_lock.toml'));
    migrate(runDir, baseline, env);
    client = await connect(testUrl);
    let dataBefore, guardsBefore;
    try {
      assert.equal((await client.query('SELECT count(*)::int AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL')).rows[0].n, names.filter(name=>name<compatibilityBoundary).length);
      manifest.legacy = await legacyFixture(client); dataBefore = await fingerprint(client, true); guardsBefore = await invariants(client);
    } finally { await client.end(); }
    migrate(runDir, migrations, env);
    client = await connect(testUrl);
    try {
      const dataAfter = await fingerprint(client, true);
      for (const [table, value] of Object.entries(dataBefore)) if (table !== '_prisma_migrations') assert.deepEqual(dataAfter[table], value, 'Migration changed existing synthetic data: ' + table);
      assertExistingInvariants(guardsBefore, await invariants(client));
      const rows = (await client.query('SELECT id,branch_location_snapshot FROM bookings WHERE id=ANY($1::uuid[])', [[manifest.legacy.completedId, manifest.legacy.pendingId]])).rows;
      assert.equal(rows.length, 2); assert.ok(rows.every(row => row.branch_location_snapshot === null));
      manifest.migrations = (await client.query('SELECT migration_name,checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name')).rows;
      assert.equal(manifest.migrations.length, names.length);
      for (const item of manifest.migrations) assert.equal(item.checksum, createHash('sha256').update(fs.readFileSync(path.join(migrations, item.migration_name, 'migration.sql'))).digest('hex'));
      manifest.preservation = { existingSyntheticDataUnchanged: true, existingGuardsUnchanged: true, legacySnapshotsStillNull: true };
    } finally { await client.end(); }
    manifest.sourceAfterPreparation = await sourceState();
    assert.deepEqual(manifest.sourceAfterPreparation, manifest.sourceBefore, 'Current application DB changed during observation; stop and investigate without writing to it');
    manifest.prepared = true; fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify({ prepared: true, database: name, migrations: manifest.migrations.length, preservation: manifest.preservation, currentDatabaseUnchanged: true, manifest: manifestPath }));
  } else {
    manifestPath = path.resolve(process.argv[3] ?? '');
    assert.ok(manifestPath.startsWith(artifactRoot + path.sep) && path.basename(manifestPath) === 'manifest.json');
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); await verifyTest(manifest);
    if (mode === '--test') {
      assert.equal(manifest.prepared, true);
      const suite = process.argv[4] ?? 'branch-change-postgres.test.cjs';
      assert.ok(['branch-change-postgres.test.cjs', 'outbox-recovery-postgres.test.cjs', 'location-postgres.test.cjs', 'legacy-location-postgres.test.cjs','review-photos-postgres.test.cjs','chat-postgres.test.cjs','mutation-authority-postgres.test.cjs','upload-safety-postgres.test.cjs'].includes(suite), 'Only approved isolated suites may run');
      const result = spawnSync(process.execPath, ['--test', 'tests/backend/' + suite], { cwd: root, env: cleanEnvironment(urlFor(manifest.database), manifest.database), encoding: 'utf8', timeout: 180000 });
      const log = redact((result.stdout ?? '') + '\n' + (result.stderr ?? '')), logPath = path.join(path.dirname(manifestPath), 'integration.log');
      if (fs.existsSync(logPath)) fs.copyFileSync(logPath, path.join(path.dirname(manifestPath), 'integration-previous-' + randomBytes(3).toString('hex') + '.log'));
      fs.writeFileSync(logPath, log);
      manifest.integrationPassed = result.status === 0;
      manifest.sourceAfterTests = await sourceState();
      assert.deepEqual(manifest.sourceAfterTests, manifest.sourceBefore, 'Current application DB changed during observation; no write to it was authorized');
      if (manifest.integrationPassed) delete manifest.failure;
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
      process.stdout.write(log); assert.equal(result.status, 0, 'Isolated integration tests failed');
    } else {
      const admin = await connect(urlFor('postgres'));
      try { await admin.query('DROP DATABASE ' + quote(manifest.database)); } finally { await admin.end(); }
      manifest.sourceAfterCleanup = await sourceState();
      assert.deepEqual(manifest.sourceAfterCleanup, manifest.sourceBefore, 'Current application database changed during observation');
      manifest.cleanedAt = new Date().toISOString(); fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
      console.log(JSON.stringify({ cleaned: true, database: manifest.database, currentDatabaseUnchanged: true }));
    }
  }
} catch (error) {
  if (manifest && manifestPath) { manifest.failure = { code: typeof error.code === 'string' ? error.code : 'CHECK_FAILED', message: redact(error.message) }; fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2)); }
  console.error(JSON.stringify({ failed: true, code: typeof error.code === 'string' ? error.code : 'CHECK_FAILED', message: redact(error.message), manifest: manifestPath ?? null }));
  process.exitCode = 1;
}
