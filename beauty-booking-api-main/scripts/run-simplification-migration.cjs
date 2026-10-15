// Applies only the reviewed migration; first to an isolated restored database.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),{createHash}=require('node:crypto'),{Client}=require('pg');
process.loadEnvFile('.env');
const mode=process.argv[2];assert.ok(['rehearse','apply'].includes(mode));
const out=path.resolve('../report-output/database-simplification');
const rehearsal=JSON.parse(fs.readFileSync(path.join(out,'rehearsal.json'),'utf8'));
const backup=JSON.parse(fs.readFileSync(path.join(out,'backup.json'),'utf8'));
const inventory=JSON.parse(fs.readFileSync(path.join(out,'inventory-before.json'),'utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
assert.equal(hash(fs.readFileSync(backup.file)),backup.sha256);
assert.equal(backup.sha256,rehearsal.backupSha256);
const migration='20261015_simplify_retired_and_one_to_one_tables';
const migrationPath=path.resolve('prisma/migrations',migration,'migration.sql');
const migrationHash=hash(fs.readFileSync(migrationPath));
const rootUrl=new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1','[::1]'].includes(rootUrl.hostname));assert.equal(rootUrl.pathname,'/glowbook_db');
assert.match(rehearsal.database,/^beautybook_test_simplification_\d+$/);
const database=mode==='apply'?'glowbook_db':rehearsal.database;
const url=new URL(rootUrl);url.pathname='/'+database;
const backupFingerprint=JSON.parse(fs.readFileSync(path.join(out,'backup-fingerprint.json'),'utf8'));
assert.equal(backupFingerprint.backupSha256,backup.sha256);
url.searchParams.set('options',`-c beautybook.simplification_snapshot=${backupFingerprint.fingerprint}`);
const qi=s=>'"'+s.replaceAll('"','""')+'"';
const currentSchema=fs.readFileSync('prisma/schema.prisma','utf8');
const currentTables=[...currentSchema.matchAll(/^model\s+\w+\s*\{([\s\S]*?)^\}/gm)].map(m=>m[1].match(/@@map\("([^"]+)"\)/)[1]);
assert.equal(currentTables.length,110,'Unexpected final model count');
const merged={booking_contacts:'bookings',branch_onboarding_progress:'branches',branch_booking_policies:'branches',marketing_preferences:'customer_profiles',cancellation_policies:'businesses'};
const kept=inventory.tables.filter(t=>t.schemaname==='public'&&currentTables.includes(t.tablename));
const client=new Client({connectionString:url.toString(),application_name:'beautybook-schema-simplification'});

async function snapshot(){
 const result={};
 for(const t of kept){
  // Only pre-migration columns are compared: every retained cell must survive.
  const cols=(await client.query('SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position',['public',t.tablename])).rows.map(r=>r.column_name);
  const oldCols=mode==='apply'?JSON.parse(fs.readFileSync(path.join(out,'rehearsal-result.json'),'utf8')).columns[t.tablename]:cols;
  result[t.tablename]={columns:oldCols,...(await client.query(`SELECT count(*)::int n, md5(coalesce(string_agg(to_jsonb(t)::text,',' ORDER BY to_jsonb(t)::text),'')) hash FROM (SELECT ${oldCols.map(qi).join(',')} FROM public.${qi(t.tablename)}) t`)).rows[0]};
 }
 return result;
}
async function afterSnapshot(columns){
 const result={};for(const [table,cols] of Object.entries(columns))result[table]=(await client.query(`SELECT count(*)::int n,md5(coalesce(string_agg(to_jsonb(t)::text,',' ORDER BY to_jsonb(t)::text),'')) hash FROM (SELECT ${cols.map(qi).join(',')} FROM public.${qi(table)}) t`)).rows[0];return result;
}
async function foreignKeys(){
 const fks=(await client.query(`SELECT n.nspname ns,t.relname tab,pn.nspname pns,p.relname parent,c.conname,
 ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.ord) cols,
 ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num ORDER BY k.ord) pcols
 FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_class p ON p.oid=c.confrelid JOIN pg_namespace pn ON pn.oid=p.relnamespace WHERE c.contype='f' AND n.nspname='public'`)).rows;
 for(const f of fks){const a=f.cols.map(c=>`s.${qi(c)} IS NOT NULL`).join(' AND '),b=f.cols.map((c,i)=>`p.${qi(f.pcols[i])}=s.${qi(c)}`).join(' AND ');assert.equal((await client.query(`SELECT count(*)::int n FROM ${qi(f.ns)}.${qi(f.tab)} s WHERE ${a} AND NOT EXISTS(SELECT 1 FROM ${qi(f.pns)}.${qi(f.parent)} p WHERE ${b})`)).rows[0].n,0,f.conname);}
 return fks.length;
}
(async()=>{const result={mode,database,migration,migrationHash,state:'PREFLIGHT'};try{
 await client.connect();
 const history=(await client.query('SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations')).rows;
 assert.ok(!history.some(m=>!m.finished_at&&!m.rolled_back_at),'Unresolved migration failure');
 assert.ok(!history.some(m=>m.migration_name===migration&&m.finished_at),'Migration already applied');
 const pre=await snapshot();const columns=Object.fromEntries(Object.entries(pre).map(([k,v])=>[k,v.columns]));
 const before=Object.fromEntries(Object.entries(pre).map(([k,{columns,...stats}])=>[k,stats]));
 if(mode==='apply'){
  const verified=JSON.parse(fs.readFileSync(path.join(out,'rehearsal-result.json'),'utf8'));
  assert.equal(verified.state,'VERIFIED');assert.equal(verified.migrationHash,migrationHash);
  assert.deepEqual(before,verified.before,'Source changed since restored rehearsal; create fresh backup/rehearsal');
  assert.equal(JSON.parse(fs.readFileSync(path.join(out,'application-checks.json'),'utf8')).state,'PASSED','Application checks required');
 }
 const stage=path.join(out,'migration-stage');fs.mkdirSync(stage,{recursive:true});
 for(const m of history.filter(m=>m.finished_at&&!m.rolled_back_at)){
  const file=path.resolve('prisma/migrations',m.migration_name,'migration.sql');assert.equal(hash(fs.readFileSync(file)),m.checksum,m.migration_name);
  fs.mkdirSync(path.join(stage,m.migration_name),{recursive:true});fs.copyFileSync(file,path.join(stage,m.migration_name,'migration.sql'));
 }
 fs.mkdirSync(path.join(stage,migration),{recursive:true});fs.copyFileSync(migrationPath,path.join(stage,migration,'migration.sql'));
 fs.copyFileSync('prisma/migrations/migration_lock.toml',path.join(stage,'migration_lock.toml'));
 const run=spawnSync(process.execPath,['node_modules/prisma/build/index.js','migrate','deploy','--config','prisma.deployment.config.ts'],{env:{...process.env,DATABASE_URL:url.toString(),BEAUTYBOOK_STAGED_MIGRATIONS:stage,PRISMA_SCHEMA_ENGINE_BINARY:path.resolve('node_modules/@prisma/engines/schema-engine-windows.exe')},encoding:'utf8',windowsHide:true});
 fs.writeFileSync(path.join(out,mode+'-migration.log'),((run.stdout||'')+(run.stderr||'')).replaceAll(url.toString(),'[DATABASE]'));
 assert.equal(run.status,0,'Migration command failed; see local log');
 const after=await afterSnapshot(columns);assert.deepEqual(after,before,'Retained rows changed');
 result.foreignKeysVerified=await foreignKeys();
 const tables=(await client.query("SELECT schemaname,tablename FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY schemaname,tablename")).rows;
 assert.equal(tables.length,111);assert.ok(tables.every(t=>t.schemaname==='public'));
 assert.deepEqual(tables.map(t=>t.tablename).sort(),[...currentTables,'_prisma_migrations'].sort());
 Object.assign(result,{state:'VERIFIED',before,after,columns,tables,modelCount:110,physicalTableCount:111,merged,checkedAt:new Date().toISOString()});
 fs.writeFileSync(path.join(out,mode==='apply'?'deployment-result.json':'rehearsal-result.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({state:result.state,database,models:110,physicalTables:111,preservedTables:kept.length,foreignKeysVerified:result.foreignKeysVerified}));
 }catch(e){result.state='FAILED';result.error=e.code||e.message;fs.writeFileSync(path.join(out,mode+'-failed.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({state:'FAILED',error:result.error}));process.exitCode=1;}finally{await client.end();}})();
