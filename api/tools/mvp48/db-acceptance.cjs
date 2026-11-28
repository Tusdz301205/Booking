// Isolated initial migration acceptance. No source DB connection or deletion.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto'),{spawnSync}=require('node:child_process');
const {Client}=require('pg');
const root=path.resolve(__dirname,'../..'),[mode,database]=process.argv.slice(2);
if(!/^mvp48_p1_[a-z0-9_]+$/.test(database)||process.env.POSTGRES_DB!=='beautybook_mvp48_dev'||process.env.POSTGRES_USER!=='beautybook_mvp48')throw Error('Unrecognized isolated DB');
const output=path.join(root,'.local/mvp48');
const suites=['baseline','identity-catalog','identity-concurrency','booking','booking-concurrency','recurring','recurring-concurrency','promotion','promotion-concurrency','review','review-concurrency','media','media-concurrency','outbox'];
const hash=x=>createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex');
async function main(){
 if(mode==='tests'){
  const results=[];
  for(const suite of suites){
   const r=spawnSync(process.execPath,[path.join(__dirname,'db-harness.cjs'),'--database',database,'--suite',suite],{encoding:'utf8',env:process.env});
   fs.writeFileSync(path.join(output,database+'-'+suite+'.log'),(r.stdout??'')+(r.stderr??''));
   if(r.status!==0)throw Error('Suite failed: '+suite+'; see ignored local log');
   const count=r.stdout.match(new RegExp('PASS '+suite+': (\\d+) PostgreSQL assertions'));
   if(!count)throw Error('Missing assertion evidence');results.push({suite,passed:+count[1],failed:0});console.log(suite+': '+count[1]+' PASS');
  }
  fs.writeFileSync(path.join(output,database+'-tests.json'),JSON.stringify(results,null,2)+'\n');return;
 }
 if(mode!=='snapshot')throw Error('Unknown mode');
 const c=new Client({host:'127.0.0.1',port:5432,user:process.env.POSTGRES_USER,password:process.env.POSTGRES_PASSWORD,database});await c.connect();
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const names=(await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(x=>x.tablename),tables=[];
  if(names.filter(n=>n!=='_prisma_migrations').length!==48)throw Error('Expected48 application tables');
  for(const name of names){if(!/^[a-z_]+$/.test(name))throw Error('Unexpected table name');const rows=(await c.query('SELECT row_to_json(t)::text AS row FROM "'+name+'" t ORDER BY row_to_json(t)::text COLLATE "C"')).rows;tables.push({name,count:rows.length,sha256:hash(rows.map(x=>x.row).join('\n'))});}
  const queries={
   columns:"SELECT table_name,column_name,data_type,udt_name,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position",
   constraints:"SELECT c.relname,p.conname,p.contype,p.convalidated,p.condeferrable,p.condeferred,pg_get_constraintdef(p.oid) definition FROM pg_constraint p JOIN pg_class c ON c.oid=p.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY c.relname,p.conname",
   indexes:"SELECT c.relname AS tablename,i.relname AS indexname,pg_get_indexdef(i.oid) AS indexdef,x.indisvalid,x.indisready,x.indislive FROM pg_index x JOIN pg_class c ON c.oid=x.indrelid JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY c.relname,i.relname",
   triggers:"SELECT c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname",
   functions:"SELECT p.proname,pg_get_function_identity_arguments(p.oid) args,pg_get_functiondef(p.oid) definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'mvp48_%' ORDER BY p.proname,args",
   enums:"SELECT t.typname,e.enumlabel,e.enumsortorder FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid ORDER BY t.typname,e.enumsortorder"
  };
  const schema={};for(const [key,sql] of Object.entries(queries))schema[key]=(await c.query(sql)).rows;
  if(schema.constraints.some(x=>!x.convalidated))throw Error('Unvalidated application constraint');
  if(schema.indexes.some(x=>!x.indisvalid||!x.indisready||!x.indislive))throw Error('Invalid/not-ready/dead application index');
  if(schema.triggers.some(x=>x.tgenabled!=='O'))throw Error('Application trigger is not enabled for origin writes');
  // PostgreSQL may flatten nested AND nodes when reparsing pg_dump CHECK DDL.
  // Canonicalize using PostgreSQL's own parser on empty TEMP tables; retain all
  // operators/grouping rather than stripping parentheses from expressions.
  for(const rule of schema.constraints.filter(x=>x.contype==='c')){
   if(!/^[a-z_]+$/.test(rule.relname))throw Error('Unexpected constraint table');
   await c.query('CREATE TEMP TABLE acceptance_check (LIKE public."'+rule.relname+'") ON COMMIT DROP');
   await c.query('ALTER TABLE acceptance_check ADD CONSTRAINT acceptance_rule '+rule.definition);
   rule.definition=(await c.query("SELECT pg_get_constraintdef(oid) definition FROM pg_constraint WHERE conrelid='pg_temp.acceptance_check'::regclass AND conname='acceptance_rule'")).rows[0].definition;
   await c.query('DROP TABLE acceptance_check');
  }
  await c.query('ROLLBACK'); // Only parser TEMP tables were written; persist nothing.
  const result={database,tables,schemaSha256:hash(schema),schema,rows:tables.reduce((s,t)=>s+t.count,0)};
  fs.writeFileSync(path.join(output,database+'-snapshot.json'),JSON.stringify(result,null,2)+'\n');console.log('SNAPSHOT '+database+': '+tables.length+' tables, '+result.rows+' rows, schema '+result.schemaSha256);
 }finally{await c.end();}
}
main().catch(e=>{console.error(String(e.message).replaceAll(process.env.POSTGRES_PASSWORD??'UNUSED','[REDACTED]'));process.exitCode=1;});
