const fs=require('node:fs');
const path=require('node:path');
const {Client}=require('pg');
process.loadEnvFile('.env');
const out=path.resolve('../report-output/database-simplification');
fs.mkdirSync(out,{recursive:true});
const source=fs.readFileSync('prisma/schema.prisma','utf8');
const models=[...source.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)].map(m=>({model:m[1],table:m[2].match(/@@map\("([^"]+)"\)/)?.[1]||m[1],body:m[2]}));
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):/\.ts$/.test(e.name)&&!e.name.endsWith('.spec.ts')?[path.join(dir,e.name)]:[]);}
const sources=walk('src').map(p=>({p,text:fs.readFileSync(p,'utf8')}));
const client=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000,query_timeout:20000});
const qi=s=>'"'+s.replaceAll('"','""')+'"';
(async()=>{try{
 await client.connect();await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 const tables=(await client.query("SELECT schemaname,tablename FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY schemaname,tablename")).rows;
 const fks=(await client.query("SELECT conname,conrelid::regclass::text AS source,confrelid::regclass::text AS target,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='f' ORDER BY conname")).rows;
 const functions=(await client.query("SELECT n.nspname AS schema,p.proname,pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND p.prokind='f'")).rows;
 for(const t of tables){
  t.rows=Number((await client.query(`SELECT count(*)::text AS n FROM ${qi(t.schemaname)}.${qi(t.tablename)}`)).rows[0].n);
  const m=t.schemaname==='public'?models.find(m=>m.table===t.tablename):null;
  t.model=m?.model||null;
  const delegate=m?m.model[0].toLowerCase()+m.model.slice(1):null;
  t.runtimeHits=sources.flatMap(s=>s.text.split(/\r?\n/).flatMap((line,i)=> (delegate&&new RegExp('\\.'+delegate+'\\b').test(line)||line.includes(t.tablename))?[{path:s.p,line:i+1,text:line.trim().slice(0,250)}]:[]));
 }
 const meta=(await client.query('SELECT current_database() AS database,version() AS version')).rows[0];
 await client.query('ROLLBACK');
 const result={capturedAt:new Date().toISOString(),...meta,models:models.length,tables,fks,functions};
 fs.writeFileSync(path.join(out,'inventory-before.json'),JSON.stringify(result,null,2));
 fs.writeFileSync(path.join(out,'model-usage.json'),JSON.stringify(models.map(({body,...m})=>({...m,hits:tables.find(t=>t.model===m.model)?.runtimeHits||[]})),null,2));
 console.log(JSON.stringify({database:meta.database,models:models.length,tableCount:tables.length,nonPrisma:tables.filter(t=>!t.model).map(t=>({schema:t.schemaname,table:t.tablename,rows:t.rows,runtimeHits:t.runtimeHits.length})),noDirectDelegate:tables.filter(t=>t.model&&!t.runtimeHits.length).map(t=>({table:t.tablename,rows:t.rows}))},null,2));
}catch(e){console.log(JSON.stringify({failed:e.code||e.name}));process.exitCode=1;}finally{await client.end();}})();
