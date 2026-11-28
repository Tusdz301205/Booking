import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const serviceConsumers=['booking_services','combo_services','customer_saved_services','promotion_services','service_images','service_variants','staff_services'];
export function expectedForeignKeys(sql){const keys=[...sql.matchAll(/ALTER TABLE "([a-z_]+)" ADD CONSTRAINT "([a-z_]+)" FOREIGN KEY \(([^)]+)\) REFERENCES "([a-z_]+)"\(([^)]+)\) ON DELETE RESTRICT ON UPDATE RESTRICT;/g)].map(m=>({child:m[1],parent:m[4],conname:m[2],parent_schema:'public',child_columns:[...m[3].matchAll(/"([a-z_]+)"/g)].map(x=>x[1]),parent_columns:[...m[5].matchAll(/"([a-z_]+)"/g)].map(x=>x[1]),confupdtype:'r',confdeltype:'r'}));assert.equal(keys.length,115,'Expected all115 frozen migration FKs');return keys;}
export function verifyForeignKeys(actual,expected){assert.equal(actual.length,expected.length,'Missing or unexpected foreign key');for(const wanted of expected){const found=actual.find(x=>x.child===wanted.child&&x.conname===wanted.conname);assert.ok(found,'Missing '+wanted.conname);for(const [key,value] of Object.entries(wanted))assert.deepEqual(found[key],value,wanted.conname+' '+key);assert.equal(found.convalidated,true,wanted.conname+' unvalidated');}}
export const pairingQueries={
 service_category_tenant:`SELECT count(*)::text AS n FROM services s JOIN branches b ON b.id=s.branch_id JOIN service_categories c ON c.id=s.category_id WHERE c.business_id<>b.business_id`,
 active_staff_qualification_branch:`SELECT count(*)::text AS n FROM staff_services q JOIN staff_profiles p ON p.id=q.staff_id JOIN services s ON s.id=q.service_id WHERE q.active AND p.branch_id<>s.branch_id`,
 combo_service_branch:`SELECT count(*)::text AS n FROM combo_services x JOIN combos c ON c.id=x.combo_id JOIN services s ON s.id=x.service_id WHERE c.branch_id<>s.branch_id`,
 combo_variant_service:`SELECT count(*)::text AS n FROM combo_services x JOIN service_variants v ON v.id=x.variant_id WHERE v.service_id<>x.service_id`,
 booking_service_branch:`SELECT count(*)::text AS n FROM booking_services i JOIN bookings b ON b.id=i.booking_id JOIN services s ON s.id=i.service_id WHERE s.branch_id<>b.branch_id`,
 booking_variant_service:`SELECT count(*)::text AS n FROM booking_services i JOIN service_variants v ON v.id=i.variant_id WHERE v.service_id<>i.service_id`,
 booking_combo_branch:`SELECT count(*)::text AS n FROM booking_services i JOIN bookings b ON b.id=i.booking_id JOIN combos c ON c.id=i.combo_id WHERE c.branch_id<>b.branch_id`,
 booking_category_snapshot_tenant:`SELECT count(*)::text AS n FROM booking_services i JOIN bookings b ON b.id=i.booking_id JOIN branches br ON br.id=b.branch_id JOIN service_categories c ON c.id=i.category_snapshot_id WHERE c.business_id<>br.business_id`,
 active_booking_staff_branch:`SELECT count(*)::text AS n FROM booking_services i JOIN bookings b ON b.id=i.booking_id JOIN staff_profiles p ON p.id=i.staff_id WHERE b.status IN ('PENDING','CONFIRMED','CHECKED_IN') AND p.branch_id<>b.branch_id`,
 promotion_branch_tenant:`SELECT count(*)::text AS n FROM promotions p JOIN branches b ON b.id=p.branch_id WHERE b.business_id<>p.business_id`,
 promotion_service_scope:`SELECT count(*)::text AS n FROM promotion_services x JOIN promotions p ON p.id=x.promotion_id JOIN services s ON s.id=x.service_id JOIN branches b ON b.id=s.branch_id WHERE b.business_id<>p.business_id OR p.branch_id IS NOT NULL AND p.branch_id<>s.branch_id`,
 promotion_combo_scope:`SELECT count(*)::text AS n FROM promotion_combos x JOIN promotions p ON p.id=x.promotion_id JOIN combos c ON c.id=x.combo_id JOIN branches b ON b.id=c.branch_id WHERE b.business_id<>p.business_id OR p.branch_id IS NOT NULL AND p.branch_id<>c.branch_id`,
 booking_promotion_scope:`SELECT count(*)::text AS n FROM booking_services i JOIN bookings b ON b.id=i.booking_id JOIN branches br ON br.id=b.branch_id JOIN promotions p ON p.id=i.promotion_id WHERE p.business_id<>br.business_id OR p.branch_id IS NOT NULL AND p.branch_id<>b.branch_id`,
 recurring_booking_scope:`SELECT count(*)::text AS n FROM bookings b JOIN recurring_booking_plans p ON p.id=b.recurring_plan_id WHERE b.branch_id<>p.branch_id OR b.customer_id<>p.customer_id`,
};
export function identity(database,env){
 assert.ok(['mvp48_p1_replay_20261016a','mvp48_p1_restore_20261016a','mvp48_p1_final_replay_20261020a','mvp48_p1_final_restore_20261020a'].includes(database),'Only explicitly named NEW replay/restore databases are allowed');
 assert.equal(env.POSTGRES_DB,'beautybook_mvp48_dev');assert.equal(env.POSTGRES_USER,'beautybook_mvp48');assert.ok(env.POSTGRES_PASSWORD,'Development credential required');
 return {host:'127.0.0.1',port:5432,database,user:env.POSTGRES_USER,password:env.POSTGRES_PASSWORD,connectionTimeoutMillis:5000};
}
export function quoted(name){assert.match(name,/^[a-z_][a-z0-9_]*$/);return '"'+name+'"';}
export function schemaTables(schema){const models=[...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)];assert.equal(models.length,48);const tables=models.map(m=>m[2].match(/@@map\("([^"]+)"\)/)?.[1]);assert.ok(tables.every(Boolean));assert.equal(new Set(tables).size,48);return tables.sort();}
export function hashRows(rows){const hash=createHash('sha256');let count=0;for(const row of rows){if(count++)hash.update('\n');hash.update(row);}return {count,sha256:hash.digest('hex')};}
async function fingerprint(c,table){
 const hash=createHash('sha256');let count=0;
 await c.query('DECLARE reconcile_rows NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS row FROM public.'+quoted(table)+' t ORDER BY row_to_json(t)::text COLLATE "C"');
 try{for(;;){const batch=(await c.query('FETCH FORWARD 512 FROM reconcile_rows')).rows;if(!batch.length)break;for(const row of batch){if(count++)hash.update('\n');hash.update(row.row);}}}finally{await c.query('CLOSE reconcile_rows');}
 return {table,count,sha256:hash.digest('hex')};
}
export async function reconcile(c,database,workspace=root){
 const schemaPath=path.join(workspace,'prisma/schema.prisma'),schema=fs.readFileSync(schemaPath,'utf8'),tables=schemaTables(schema),state=JSON.parse(fs.readFileSync(path.join(workspace,'docs/beautybook-mvp48/SCHEMA_STATE.json')));
 assert.equal(state.state,'FROZEN');assert.equal(createHash('sha256').update(fs.readFileSync(schemaPath)).digest('hex'),state.frozenSha256);
 const source=JSON.parse(fs.readFileSync(path.join(workspace,'docs/beautybook-mvp48/evidence/source-db.json')));assert.equal(source.decision,'ADR-005 ACCEPTED');assert.equal(source.oldDatabaseModified,false);assert.equal(source.futureImportRequiresSeparatePlan,true);
 await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try{
  const observed=(await c.query("SELECT current_database() AS database,current_user AS username,current_setting('transaction_read_only') AS readonly,current_setting('transaction_isolation') AS isolation")).rows[0];assert.equal(observed.database,database);assert.equal(observed.username,'beautybook_mvp48');assert.equal(observed.readonly,'on');assert.equal(observed.isolation,'repeatable read');
  const actual=(await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations' ORDER BY tablename")).rows.map(r=>r.tablename);assert.deepEqual(actual,tables);
  const migrationRows=(await c.query('SELECT migration_name,checksum,finished_at,rolled_back_at FROM public._prisma_migrations ORDER BY migration_name')).rows;assert.equal(migrationRows.length,9);let migrationSql='';
  for(const m of migrationRows){assert.ok(m.finished_at&&!m.rolled_back_at);const sql=fs.readFileSync(path.join(workspace,'prisma/migrations',m.migration_name,'migration.sql'));assert.equal(createHash('sha256').update(sql).digest('hex'),m.checksum);migrationSql+=sql.toString()+'\n';}
  const fks=(await c.query(`SELECT child.relname AS child,parent.relname AS parent,pn.nspname AS parent_schema,k.conname,k.confupdtype,k.confdeltype,k.convalidated,
    ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY v(n,pos) JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=v.n ORDER BY v.pos) AS child_columns,
    ARRAY(SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY v(n,pos) JOIN pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=v.n ORDER BY v.pos) AS parent_columns
    FROM pg_constraint k JOIN pg_class child ON child.oid=k.conrelid JOIN pg_class parent ON parent.oid=k.confrelid JOIN pg_namespace n ON n.oid=child.relnamespace JOIN pg_namespace pn ON pn.oid=parent.relnamespace
    WHERE k.contype='f' AND n.nspname='public' ORDER BY child.relname,k.conname`)).rows;
  verifyForeignKeys(fks,expectedForeignKeys(migrationSql));
  const fkResults=[];
  for(const fk of fks){assert.ok(fk.convalidated,fk.conname);assert.ok(tables.includes(fk.child)&&tables.includes(fk.parent));assert.equal(fk.child_columns.length,fk.parent_columns.length);const nonnull=fk.child_columns.map(k=>'c.'+quoted(k)+' IS NOT NULL').join(' AND '),join=fk.child_columns.map((k,i)=>'p.'+quoted(fk.parent_columns[i])+'=c.'+quoted(k)).join(' AND ');const count=Number((await c.query('SELECT count(*)::text AS n FROM public.'+quoted(fk.child)+' c WHERE '+nonnull+' AND NOT EXISTS (SELECT 1 FROM public.'+quoted(fk.parent)+' p WHERE '+join+')')).rows[0].n);assert.equal(count,0,fk.conname);fkResults.push({...fk,orphans:count});}
  const serviceFks=fkResults.filter(f=>f.parent==='services');assert.deepEqual(serviceFks.map(f=>f.child).sort(),serviceConsumers);for(const fk of serviceFks){assert.deepEqual(fk.child_columns,['service_id']);assert.deepEqual(fk.parent_columns,['id']);assert.equal(fk.confupdtype,'r');assert.equal(fk.confdeltype,'r');}
  const pairings=[];for(const [name,sql] of Object.entries(pairingQueries)){const mismatches=Number((await c.query(sql)).rows[0].n);assert.equal(mismatches,0,name);pairings.push({name,mismatches});}
  const snapshots=(await c.query(`SELECT count(*)::text AS units,count(*) FILTER(WHERE variant_id IS NOT NULL)::text AS variant_units,count(*) FILTER(WHERE combo_id IS NOT NULL)::text AS combo_units,count(*) FILTER(WHERE promotion_id IS NOT NULL)::text AS promotion_units FROM booking_services`)).rows[0];
  const snapshotColumns=(await c.query("SELECT column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='booking_services' AND (column_name LIKE '%snapshot%' OR column_name IN ('service_id','staff_id','variant_id','combo_id','promotion_id')) ORDER BY column_name")).rows;
  const triggers=(await c.query("SELECT c.relname AS table_name,t.tgname,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal AND c.relname IN ('bookings','booking_services','booking_contacts','recurring_booking_plans','promotion_services','staff_profiles') ORDER BY c.relname,t.tgname")).rows;
  const fingerprints=[];for(const table of [...tables,'_prisma_migrations'].sort())fingerprints.push(await fingerprint(c,table));
  await c.query('ROLLBACK');
  return {status:'PASS',database:observed,schema:{models:48,sha256:state.frozenSha256},migrationCount:migrationRows.length,foreignKeys:fkResults,serviceConsumers:serviceFks,pairings,snapshots,snapshotColumns,triggers,fingerprints,dataScope:{legacyImport:'NOT_APPLICABLE_USER_APPROVED_FRESH_ONLY',legacyCounts:'UNKNOWN',oldAccess:'NOT_RUN',backfill:'NOT_RUN',stableIdPolicy:'Future import must preserve BranchServiceOffering.id as Service.id; BusinessService/CanonicalService IDs cannot replace it. No legacy IDs were imported or compared in this execution.',futureBlockers:['Explicit source-to-target Service/variant/staff/promotion/recurring consumer mapping and ID/timestamp/row reconciliation required before any import.','Do not guess primary branch for multi-branch StaffBranchAssignment or broaden selected promotion scopes to business-wide.','Preserve BookingContact/purchased names/prices/discounts/category/consent/history/audit snapshots; do not regenerate from current profiles or rewrite historical totals.']},limits:['Read-only repeatable snapshot of NEW synthetic development database; hashes contain no exported row contents.','FK/row hashes prove current graph integrity, not legacy migration equivalence. Snapshot immutability/tenant/recurring/promotion behavior is validated by separate PostgreSQL suites.','Historical terminal staff references may differ from the current staff branch/active qualifications; only active reservations and current active qualification branch scopes are checked. No legacy staff transfer is inferred.','P7 replay/backup/restore/generated-client gate and P8 acceptance remain separate.']};
 }catch(error){await c.query('ROLLBACK');throw error;}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 let c;try{const database=process.argv[2],settings=identity(database,process.env),{Client}=createRequire('/app/package.json')('pg');c=new Client(settings);await c.connect();process.stdout.write(JSON.stringify(await reconcile(c,database),null,2)+'\n');}catch(error){console.error('Reconciliation failed:',String(error.message).replaceAll(process.env.POSTGRES_PASSWORD??'UNSET_SECRET','[REDACTED]'));process.exitCode=1;}finally{if(c)await c.end();}
}
