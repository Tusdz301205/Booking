'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {id,guard,rows,fixtureOwned,run,readManifestIds,DATABASE}=require('./seed-customer-showcase.cjs');
const inventory=require('./customer-showcase-fixture-inventory.json');
const env={NODE_ENV:'development',POSTGRES_DB:'beautybook_mvp48_dev',DATABASE_URL:'postgresql://fixture:unused@host.docker.internal:55448/'+DATABASE,SHOWCASE_SCOPE:DATABASE};
test('connection guard rejects production, wrong DB/host/port and overrides',()=>{
  guard(env);
  for(const changes of [{NODE_ENV:'production'},{POSTGRES_DB:'postgres'},{DATABASE_URL:undefined},{SHOWCASE_SCOPE:'all'},{DATABASE_URL:env.DATABASE_URL+'?options=-c%20search_path=other'},{DATABASE_URL:env.DATABASE_URL.replace(DATABASE,'production')},{DATABASE_URL:env.DATABASE_URL.replace('host.docker.internal','example.com')},{DATABASE_URL:env.DATABASE_URL.replace('55448','5432')}])assert.throws(()=>guard({...env,...changes}));
});
test('catalog covers eight districts, realistic service prices, stable IDs and qualified scheduled review staff',()=>{
  const data=rows(new Date('2026-10-20T00:00:00Z'));assert.equal(data.length,8);assert.equal(new Set(data.map(x=>x.districtId)).size,8);
  assert.equal(data.flatMap(x=>x.services).length,48);assert.equal(data.flatMap(x=>x.staff).length,24);assert.equal(data.flatMap(x=>x.reviews).length,64);
  const keys=[];
  for(const s of data){keys.push(s.businessId,s.branchId,s.ownerId,s.ownerUserId,s.categoryId,s.districtId);assert.ok(!/TEST ONLY|giả lập/.test(s.name));for(const staff of s.staff){keys.push(staff.id);assert.ok(!/giả lập|TEST ONLY/.test(staff.bio));}
    for(const v of s.services){keys.push(v.id,v.variantId);assert.ok(v.price>=80000&&v.price<=1500000);assert.ok(v.durationMinutes>=30&&v.durationMinutes<=180);assert.ok(v.description.length>35);}
    for(const r of s.reviews){keys.push(r.id,r.userId,r.customerId,r.bookingId,r.itemId);assert.ok(r.startAt<new Date('2026-10-20'));assert.notEqual(r.startAt.getUTCDay(),r.staffIndex+1);assert.ok(r.comment.includes(s.staff[r.staffIndex].name));assert.ok(r.comment.includes(s.services[r.serviceIndex].name));}
  }
  assert.equal(keys.length,new Set(keys).size);for(const key of keys)assert.match(key,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-a[a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(id('stable'),id('stable'));assert.deepEqual(rows(new Date('2026-10-20')).map(x=>x.businessId),data.map(x=>x.businessId));
  assert.deepEqual([...new Set(data.flatMap(s=>s.reviews.map(r=>r.rating)))].sort(),[1,2,3,4,5]);assert.equal(new Set(data.flatMap(s=>s.reviews.map(r=>r.comment))).size,64);
});
test('archive requires exact recorded identity and synthetic ownership, never a name alone',()=>{
  const ref={id:'a',ownerId:'o',userId:'u',name:'TEST ONLY Web browser business',slug:'test-only-web-11111111-1111-4111-a111-111111111111'};
  const row={...ref,owner:{userId:'u',user:{email:'web-bus-11111111-1111-4111-a111-111111111111@example.invalid',fullName:'TEST ONLY Web BUSINESS_OWNER'}}};
  assert.equal(fixtureOwned(ref,row,new Set()),true);
  for(const patch of [{id:'b'},{ownerId:'real'},{slug:'other'},{name:'New genuine name'},{owner:{userId:'u',user:{email:'actual@example.com',fullName:'TEST ONLY owner'}}},{owner:{userId:'real',user:row.owner.user}}])assert.equal(fixtureOwned(ref,{...row,...patch},new Set(['a'])),false);
  const arbitrary={...ref,slug:'salon-anything'};assert.equal(fixtureOwned(arbitrary,{...row,slug:arbitrary.slug},new Set()),false);assert.equal(fixtureOwned(arbitrary,{...row,slug:arbitrary.slug},new Set(['a'])),true);
});
test('dry-run is transaction READ ONLY, validates actual database and never creates rows or copies media',async()=>{
  const writes=[];
  const tx={$executeRawUnsafe:async sql=>writes.push(sql),business:{findUnique:async()=>null},district:{findUnique:async()=>null},user:{findMany:async()=>[{id:'protected-user'}]}};
  const db={$queryRawUnsafe:async()=>[{database:DATABASE}],$transaction:async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');return fn(tx);}};
  const report=await run(db,{manifestIds:new Set(),now:new Date('2026-10-20')});assert.deepEqual(writes,['SET TRANSACTION READ ONLY']);assert.equal(report.mode,'DRY_RUN');assert.equal(report.protectedExistingUsers,1);assert.equal(report.counts.reviews,64);assert.equal(report.media.length,8);
  for(const art of report.media){assert.ok(fs.existsSync(path.join(__dirname,'../..',art.asset)));assert.match(art.sha256,/^[a-f0-9]{64}$/);assert.match(art.storageKey,/\.bin$/);}
  await assert.rejects(()=>run({...db,$queryRawUnsafe:async()=>[{database:'production'}]}),/Connected database differs/);
});
test('single recovered Admin fixture requires exact ID, slug, tag, owner profile and account email',()=>{
  const ref=inventory.businesses.find(b=>b.id==='5811d6ad-4531-4ed4-b68d-e8fefbf9b5a7');assert.ok(ref);
  const row={...ref,owner:{userId:ref.userId,user:{email:'web-bus-dba0fb0c-fdf1-410c-af12-45e7be315259@example.invalid',fullName:'TEST ONLY Web BUSINESS_OWNER'}}};
  assert.equal(fixtureOwned(ref,row,new Set()),true);
  for(const key of ['id','slug','name','ownerId','userId']){
    const changed={...ref,[key]:ref[key]+'-other'},matchedRow={...row,...changed,owner:{...row.owner,userId:changed.userId}};
    assert.equal(fixtureOwned(changed,matchedRow,new Set()),false,key);
  }
  for(const user of [{...row.owner.user,email:'other-fixture@example.invalid'},{...row.owner.user,email:'actual@example.com'},{...row.owner.user,fullName:'TEST ONLY another owner'}])assert.equal(fixtureOwned(ref,{...row,owner:{...row.owner,user}},new Set()),false);
  const other=inventory.businesses.find(b=>b.id==='8ca04218-f137-40a5-a84d-74ffda4ee6a5');assert.equal(fixtureOwned(other,{...row,...other},new Set()),false,'Sibling from same run is not newly authorized');
});
test('inventory contains only synthetic catalog IDs and ownership provenance, no credentials/customer records',t=>{
  const text=JSON.stringify(inventory);assert.ok(!/password|password_hash|token|phone|date_of_birth|session|@/.test(text));assert.equal(inventory.database,DATABASE);
  for(const ref of inventory.businesses){assert.deepEqual(Object.keys(ref).sort(),['id','ownerId','userId','name','slug'].sort());assert.ok(ref.name.startsWith('TEST ONLY'));}
  const os=require('node:os'),path=require('node:path'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'glowme-manifest-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const id=inventory.businesses[0].id;fs.writeFileSync(path.join(dir,'unit-fixture.json'),JSON.stringify({scope:'TEST ONLY synthetic',businessId:id}));assert.deepEqual([...readManifestIds(dir)],[id]);
});
test('seed retains migration guards and appends aggregate lifecycle before reviews; no destructive SQL',()=>{
  const source=fs.readFileSync(path.join(__dirname,'seed-customer-showcase.cjs'),'utf8');
  assert.ok(!/TRUNCATE|DISABLE TRIGGER|session_replication_role|\.deleteMany\(|\.delete\(/i.test(source));
  assert.ok(!/tx\.(user|userRole|userSession|customerProfile|businessOwnerProfile)\.update/.test(source));
  assert.ok(source.indexOf('await tx.bookingService.create')<source.indexOf('await tx.bookingStatusHistory.create'));
  assert.ok(source.indexOf("['CONFIRMED','CHECKED_IN','COMPLETED']")<source.indexOf('await tx.review.create'));
  assert.ok(source.includes("assert.deepEqual(current,existingUsers"));
});
