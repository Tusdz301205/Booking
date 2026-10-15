const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),{createHash}=require('node:crypto'),{Client}=require('pg');
process.loadEnvFile('.env');
const out=path.resolve('../report-output/database-simplification');
const backup=JSON.parse(fs.readFileSync(path.join(out,'backup.json'),'utf8'));
assert.equal(createHash('sha256').update(fs.readFileSync(backup.file)).digest('hex'),backup.sha256);
const url=new URL(process.env.DATABASE_URL);assert.equal(url.pathname,'/glowbook_db');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const database='beautybook_test_simplification_'+Date.now();
const adminUrl=new URL(url);adminUrl.pathname='/postgres';
const admin=new Client({connectionString:adminUrl.toString()});
(async()=>{try{
 await admin.connect();await admin.query(`CREATE DATABASE "${database}"`);
 const env={...process.env,PGHOST:url.hostname,PGPORT:url.port||'5432',PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),PGDATABASE:database};
 const result=spawnSync('C:/Program Files/PostgreSQL/18/bin/pg_restore.exe',['--exit-on-error','--no-owner','--no-privileges','--dbname',database,backup.file],{env,encoding:'utf8',windowsHide:true});
 if(result.status!==0){fs.writeFileSync(path.join(out,'restore-error.log'),(result.stderr||'').replaceAll(env.PGPASSWORD,'[REDACTED]'));throw new Error('Restore failed; see local log');}
 const u=new URL(url);u.pathname='/'+database;const c=new Client({connectionString:u.toString()});await c.connect();
 try{
  const tables=(await c.query("SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('public','archive_health_20260919')")).rows;
  assert.equal(tables.length,171);
  const inventory=JSON.parse(fs.readFileSync(path.join(out,'inventory-before.json'),'utf8'));
  let snapshot='';
  const ordered=[...inventory.tables].sort((a,b)=>{const x=a.schemaname+'.'+a.tablename,y=b.schemaname+'.'+b.tablename;return x<y?-1:x>y?1:0;});
  for(const t of ordered){
   const r=await c.query(`SELECT count(*)::int n,md5(coalesce(string_agg(to_jsonb(t)::text,',' ORDER BY to_jsonb(t)::text),'')) fingerprint FROM "${t.schemaname}"."${t.tablename}" t`);
   assert.equal(r.rows[0].n,t.rows,t.tablename);
   if(t.tablename!=='_prisma_migrations')snapshot+=`${t.schemaname}.${t.tablename}:${r.rows[0].n}:${r.rows[0].fingerprint};`;
  }
  const fingerprint=createHash('md5').update(snapshot).digest('hex');
  fs.writeFileSync(path.join(out,'backup-fingerprint.json'),JSON.stringify({fingerprint,backupSha256:backup.sha256,tableCount:170},null,2));
  const manifest={state:'RESTORE_VERIFIED',database,sourceDatabase:backup.database,backupSha256:backup.sha256,tableCount:tables.length,verifiedAt:new Date().toISOString()};
  fs.writeFileSync(path.join(out,'rehearsal.json'),JSON.stringify(manifest,null,2));console.log(JSON.stringify(manifest));
 }finally{await c.end();}
}catch(e){console.log(JSON.stringify({error:e.code||e.message}));process.exitCode=1;}finally{await admin.end();}})();
