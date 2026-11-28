const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { spawn } = require('node:child_process'), { randomBytes, randomUUID } = require('node:crypto'), { Client } = require('pg');
const { apiRoot, webPath } = require('../../tests/workspace.cjs');
const args = process.argv.slice(2), option = name => { const at = args.indexOf('--' + name); return at < 0 ? undefined : args[at + 1]; };
const known=new Set(['--suite','--output','--manifest','--file','--failed-from','--concurrency']),seen=new Set();
for(let i=0;i<args.length;i+=2){assert.ok(known.has(args[i]),'Unknown test runner option');assert.ok(!seen.has(args[i]),'Options must not be repeated; --file selects one file');seen.add(args[i]);assert.ok(args[i+1]&&!args[i+1].startsWith('--'),'Option requires a value');}
assert.ok(!(seen.has('--file')&&seen.has('--failed-from')),'Choose --file or --failed-from');
const concurrency=Number(option('concurrency') || (option('suite')==='backend'||!option('suite')?2:4));assert.ok(Number.isInteger(concurrency)&&concurrency>=1&&concurrency<=8,'Concurrency must be 1..8');
const suite = option('suite') || 'backend', output = path.resolve(option('output') || path.join(apiRoot, '.local/test-results', suite + '-' + Date.now()));
assert.ok(['backend', 'web', 'mobile', 'db', 'harness', 'controls'].includes(suite)); assert.ok(output.startsWith(path.join(apiRoot, '.local') + path.sep)); fs.mkdirSync(output, { recursive: true });
const quote = name => { assert.match(name, /^beautybook_logic010_test_[a-z0-9_]+$/); return '"' + name + '"'; };
let adminUrl, targetUrl, manifest, template, templateNonce;
const state = { suite, startedAt: new Date().toISOString(), files: [], databases: [], failures: [], blocked: [] };
const env = { ...process.env };
for (const key of Object.keys(env)) if (/^(GLOWME_(?:PAYMENT_MODE|WALLET_|SEPAY_TEST_TOPUP)|WALLET_|WAITLIST_|DIRECT_DEPOSIT|SEPAY|ABSA_|PUSH_|FCM_|SMTP|GOOGLE|AWS|R2|S3|MINIO|MAIL|PASSWORD_RESET|POSTGRES|DATABASE|TEST_DATABASE|TEST_DB_|NODE_OPTIONS)/i.test(key)) delete env[key];
delete env.GLOWME_TEST_SOURCE_URL;
Object.assign(env, { GLOWME_API_ROOT:apiRoot, NODE_ENV: 'test', CHECKPOINT_DISABLE: '1', JWT_ACCESS_SECRET: randomBytes(48).toString('hex'), JWT_REFRESH_SECRET: randomBytes(48).toString('hex') });
async function client(url) { const c = new Client({ connectionString: url, connectionTimeoutMillis: 5000 }); await c.connect(); return c; }
const execute = (argv, childEnv, timeout = 180000) => new Promise(resolve => {
  const child = spawn(process.execPath, argv, { cwd: apiRoot, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); let log = '';
  child.stdout.on('data', data => log += data); child.stderr.on('data', data => log += data);
  const timer = setTimeout(() => child.kill(), timeout); child.once('error', error => { clearTimeout(timer); resolve({ exit: 1, log: log + '\n' + error.code }); });
  child.once('close', (exit, signal) => { clearTimeout(timer); resolve({ exit: exit ?? 1, signal, log }); });
});
const redact = value => {
  let result = String(value); for (const url of [adminUrl, targetUrl]) if (url) for (const secret of [url.href, url.password, decodeURIComponent(url.password)]) if (secret) result = result.replaceAll(secret, '[REDACTED]');
  return result.replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, '[DATABASE_URL]');
};
const save = () => fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(state, null, 2));
async function create(name, nonce, from = 'template0') {
  const admin = await client(adminUrl.href); try {
    assert.equal((await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [name])).rowCount, 0);
    await admin.query('CREATE DATABASE ' + quote(name) + ' TEMPLATE ' + (from === 'template0' ? 'template0' : quote(from)));
    await admin.query('COMMENT ON DATABASE ' + quote(name) + " IS 'logic010:" + nonce + "'");
    state.databases.push({ name, nonce, cleaned: false }); save();
  } finally { await admin.end(); }
}
async function drop(name, nonce) {
  const admin = await client(adminUrl.href); try {
    const row = (await admin.query("SELECT shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=$1", [name])).rows[0];
    assert.equal(row?.marker, 'logic010:' + nonce); await admin.query('DROP DATABASE ' + quote(name) + ' WITH (FORCE)');
    state.databases.find(db => db.name === name).cleaned = true; save();
  } finally { await admin.end(); }
}
(async () => {
  if (suite === 'backend' || suite === 'db') {
    const manifestPath = path.resolve(option('manifest') || ''); assert.ok(manifestPath.startsWith(path.join(apiRoot, '.local/logic010-postgres') + path.sep));
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); assert.ok(manifest.prepared && !manifest.cleanedAt); quote(manifest.database);
    if(!process.env.GLOWME_TEST_SOURCE_URL)process.loadEnvFile(path.join(apiRoot, '.env')); const source = new URL(process.env.GLOWME_TEST_SOURCE_URL||process.env.DATABASE_URL); assert.equal(decodeURIComponent(source.pathname.slice(1)), manifest.sourceDatabase); assert.notEqual(manifest.sourceDatabase, manifest.database);
    targetUrl = new URL(source); targetUrl.pathname = '/' + manifest.database; adminUrl = new URL(source); adminUrl.pathname = '/postgres';
    const proof = await client(targetUrl.href); try { assert.equal((await proof.query("SELECT shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0].marker, 'logic010:' + manifest.nonce); } finally { await proof.end(); }
    template = 'beautybook_logic010_test_' + randomBytes(8).toString('hex') + '_template'; templateNonce = randomUUID(); await create(template, templateNonce);
    const templateUrl = new URL(targetUrl); templateUrl.pathname = '/' + template;
    const configPath = path.join(output, 'prisma-test.config.ts');
    fs.writeFileSync(configPath, `import {defineConfig} from 'prisma/config';export default defineConfig({schema:${JSON.stringify(path.join(apiRoot,'prisma/schema.prisma'))},migrations:{path:${JSON.stringify(path.join(apiRoot,'prisma/migrations'))}},datasource:{url:process.env.TEST_DATABASE_URL!}});\n`);
    const migrated = await execute([path.join(apiRoot, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--config', configPath], { ...env, TEST_DATABASE_URL: templateUrl.href });
    fs.writeFileSync(path.join(output, 'template-migrate.log'), redact(migrated.log)); assert.equal(migrated.exit, 0, 'Test template migration failed');
  }
  const directory=path.join(apiRoot,suite==='controls'?'tools/mvp48':'tests/'+suite);
  const files = fs.readdirSync(directory).filter(file => /\.test\.(?:cjs|mjs)$/.test(file)).sort().map(file => path.join(directory, file));
  if (suite === 'web') files.push(...require('./discover-tests.cjs').sourceTests(webPath('src')));
  const failed=option('failed-from')?new Set(JSON.parse(fs.readFileSync(path.resolve(option('failed-from')),'utf8')).failures.map(file=>path.basename(file))):null;
  const selected = option('file') ? files.filter(file => path.basename(file) === option('file')) : failed?files.filter(file=>failed.has(path.basename(file))):files; assert.ok(selected.length);
  state.selectedFiles=selected.map(file=>path.relative(apiRoot,file));
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, selected.length) }, async () => {
    for (;;) {
      const at = index++; if (at >= selected.length) return; const file = selected[at], childEnv = { ...env }; let name, nonce;
      try {
        if (suite === 'backend' || suite === 'db') {
          name = 'beautybook_logic010_test_' + randomBytes(8).toString('hex') + '_' + at; nonce = randomUUID(); await create(name, nonce, path.basename(file)==='branch-change-postgres.test.cjs'?manifest.database:template);
          const url = new URL(targetUrl); url.pathname = '/' + name; Object.assign(childEnv, { DATABASE_URL: url.href, TEST_DATABASE_URL: url.href, TEST_DB_CONFIRM: name, TEST_DB_NONCE: nonce });
          if(!file.endsWith('-postgres.test.cjs')||path.basename(file)==='public-promotion-postgres.test.cjs')Object.assign(childEnv,{R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',R2_ACCESS_KEY_ID:'TEST_ONLY',R2_SECRET_ACCESS_KEY:'TEST_ONLY',R2_BUCKET_NAME:'test-only',R2_ENDPOINT:'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'});
        }
        if(suite==='db')childEnv.GLOWME_DB_CASE=file;
        const result = await execute(['--require', path.join(__dirname, 'test-bootstrap.cjs'), '--test', '--test-reporter=tap', suite==='db'?path.join(__dirname,'sql-case.cjs'):file], childEnv);
        const logFile = path.basename(file) + '.tap'; fs.writeFileSync(path.join(output, logFile), redact(result.log));
        const counts = {}; for (const key of ['tests','pass','fail','cancelled','skipped']) counts[key] = Number([...result.log.matchAll(new RegExp('^# ' + key + ' (\\d+)', 'gm'))].at(-1)?.[1] || 0);
        const row = { file: path.relative(apiRoot,file), exit: result.exit, signal: result.signal || null, ...counts, log: logFile }; state.files.push(row);
        if (result.exit || counts.fail || counts.cancelled) state.failures.push(row.file); console.log((result.exit ? 'FAIL ' : 'PASS ') + row.file); save();
      } catch (error) { const row = { file: path.relative(apiRoot,file), error: redact(error.code || error.message) }; state.blocked.push(row); console.log('BLOCKED ' + row.file); save(); }
      finally { if (name && state.databases.some(db => db.name === name)) await drop(name, nonce); }
    }
  }));
})().catch(error => { state.blocked.push({ error: redact(error.code || error.message) }); }).finally(async () => {
  if (template && state.databases.some(db => db.name === template && !db.cleaned)) await drop(template, templateNonce);
  state.finishedAt = new Date().toISOString(); state.total = Object.fromEntries(['tests','pass','fail','cancelled','skipped'].map(key => [key,state.files.reduce((sum,row)=>sum+(row[key]||0),0)])); save();
  console.log(JSON.stringify({ ...state.total, failedFiles: state.failures.length, blocked: state.blocked.length, output })); if (state.failures.length || state.blocked.length || state.databases.some(db=>!db.cleaned)) process.exitCode = 1;
});
