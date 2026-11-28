const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),sha=value=>createHash('sha256').update(value).digest('hex');
async function fingerprint(client){
 await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try{
  const tables=(await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r=>r.tablename);assert.equal(tables.length,49);
  const result={};for(const table of tables){assert.match(table,/^[a-z_]+$/);const rows=(await client.query('SELECT row_to_json(t)::text AS row FROM public."'+table+'" t ORDER BY row_to_json(t)::text COLLATE "C"')).rows;result[table]={count:rows.length,sha256:sha(rows.map(r=>r.row).join('\n'))};}
  const invalid=(await client.query("SELECT count(*)::int AS count FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated")).rows[0].count;assert.equal(invalid,0);
  const disabled=(await client.query("SELECT count(*)::int AS count FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace AND t.tgenabled='D'")).rows[0].count;assert.equal(disabled,0);
  await client.query('COMMIT');return result;
 }catch(error){await client.query('ROLLBACK');throw error;}
}
async function main(){
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'database/MANIFEST.json'),'utf8'));
 const bytes=fs.readFileSync(path.join(root,'database/beautybook-test.sql'));assert.equal(bytes.length,manifest.snapshotBytes);assert.equal(sha(bytes),manifest.snapshotSha256);
 assert.equal(sha(fs.readFileSync(path.join(root,'prisma/schema.prisma'))),manifest.schemaSha256);
 for(const media of manifest.media){assert.match(media.storageKey,/^[\w-]+\.bin$/);assert.equal(sha(fs.readFileSync(path.join(root,'database/media',media.storageKey))),media.sha256);}
 if(process.argv.includes('--baseline')||process.argv.includes('--database')){const {Client}=require('pg'),client=new Client({connectionString:process.env.DATABASE_URL});await client.connect();try{const actual=await fingerprint(client);assert.deepEqual(Object.keys(actual),Object.keys(manifest.tableFingerprints));const migrations=(await client.query('SELECT migration_name,checksum,finished_at,rolled_back_at FROM public._prisma_migrations ORDER BY migration_name')).rows;assert.equal(migrations.length,9);for(const m of migrations){assert.match(m.migration_name,/^[\w-]+$/);assert.ok(m.finished_at&&!m.rolled_back_at);assert.equal(sha(fs.readFileSync(path.join(root,'prisma/migrations',m.migration_name,'migration.sql'))),m.checksum);}if(process.argv.includes('--baseline')){assert.deepEqual(actual,manifest.tableFingerprints);for(const [table,count]of Object.entries(manifest.counts))assert.equal(actual[table].count,count,table);}}finally{await client.end();}}
 console.log(JSON.stringify({status:'PASS',snapshotSha256:manifest.snapshotSha256,mediaFiles:manifest.media.length,database:process.argv.includes('--database')?'connection/49tables/9migration checksums/guards PASS':'NOT_REQUESTED',baseline:process.argv.includes('--baseline')?'49 table row hashes/counts matched':'NOT_REQUESTED'}));
}
module.exports={fingerprint};if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
