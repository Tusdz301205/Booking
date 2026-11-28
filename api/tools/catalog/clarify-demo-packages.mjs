import pg from 'pg';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';
export const plan=JSON.parse(readFileSync(new URL('./demo-package-labels.json',import.meta.url),'utf8'));
export async function main(){
 const apply=process.argv.includes('--apply');
 if(process.argv.slice(2).some(a=>a!=='--apply'))throw Error('Usage: node --env-file=.env tools/catalog/clarify-demo-packages.mjs [--apply]');
 const url=new URL(process.env.DATABASE_URL);
 if(decodeURIComponent(url.pathname)!=='/glowbook_test')throw Error('This repair is scoped to glowbook_test only.');
 const c=new pg.Client({connectionString:url.href});await c.connect();
 try{
  await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  await c.query('SET LOCAL lock_timeout = \'5s\'');
  const serviceIds=[...new Set(plan.map(p=>p.serviceId))],ids=plan.map(p=>p.id);
  if(apply)await c.query('SELECT id FROM services WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[serviceIds]);
  const load=()=>c.query('SELECT * FROM service_variants WHERE id=ANY($1::uuid[]) ORDER BY id'+(apply?' FOR UPDATE':''),[ids]);
  const before=(await load()).rows;
  if(before.length!==plan.length)throw Error('The reviewed catalogue no longer matches; no changes applied.');
  for(const row of before){const entry=plan.find(p=>p.id===row.id);if(row.service_id!==entry.serviceId||row.code!==entry.code||![entry.oldName,entry.name].includes(row.name)||row.deleted_at)throw Error('Package was edited; review required: '+row.id);}
  const changed=before.filter(row=>row.name!==plan.find(p=>p.id===row.id).name);
  if(apply&&changed.length){
   mkdirSync('.local/catalog-backups',{recursive:true});
   writeFileSync('.local/catalog-backups/packages-'+Date.now()+'.json',JSON.stringify({database:'glowbook_test',savedAt:new Date().toISOString(),rows:before},null,2));
   for(const row of changed)await c.query('UPDATE service_variants SET name=$1,updated_at=now() WHERE id=$2',[plan.find(p=>p.id===row.id).name,row.id]);
   const after=(await load()).rows;
   for(let i=0;i<before.length;i++){
    const {name:_old,updated_at:_oldTime,...oldFields}=before[i],{name,updated_at:_newTime,...newFields}=after[i];
    if(name!==plan.find(p=>p.id===before[i].id).name||!isDeepStrictEqual(oldFields,newFields))throw Error('Unexpected catalogue change; transaction rolled back.');
   }
  }
  await c.query(apply?'COMMIT':'ROLLBACK');
  console.log(JSON.stringify({mode:apply?'APPLIED':'PREVIEW',database:'glowbook_test',reviewed:before.length,services:serviceIds.length,changed:changed.length,changes:changed.map(r=>({service:plan.find(p=>p.id===r.id).service,from:r.name,to:plan.find(p=>p.id===r.id).name}))},null,2));
 }catch(error){await c.query('ROLLBACK');throw error;}finally{await c.end();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
