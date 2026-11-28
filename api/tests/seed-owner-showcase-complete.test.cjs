'use strict';
// Memory orchestration tests only. These do not claim PostgreSQL workflow acceptance.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {scryptSync}=require('node:crypto');
const original=require('../tools/mvp48/seed-customer-showcase.cjs');
const seed=require('../tools/mvp48/seed-owner-showcase-complete.cjs');
const env={NODE_ENV:'development',POSTGRES_DB:'beautybook_mvp48_dev',DATABASE_URL:'postgresql://fixture:unused@127.0.0.1:55448/'+seed.DATABASE,SHOWCASE_SCOPE:seed.DATABASE,OWNER_SHOWCASE_SCOPE:seed.SCOPE};
const clone=v=>structuredClone(v);
function fixture(hooks={}) {
  const salons=original.rows(), tables={}, writes=[], sql=[];
  const put=(model,row)=>(tables[model]||=[]).push(row);
  const roles={}; ['CUSTOMER','BUSINESS_OWNER','RECEPTIONIST'].forEach(code=>{roles[code]=seed.id('test-role:'+code);put('role',{id:roles[code],code});});
  for(const s of salons) {
    put('business',{id:s.businessId,ownerId:s.ownerId,slug:'showcase-'+s.key});
    put('branch',{id:s.branchId,businessId:s.businessId});
    put('businessOwnerProfile',{id:s.ownerId,userId:s.ownerUserId});
    put('user',{id:s.ownerUserId,email:s.key+'@showcase.example.invalid',fullName:'Điều phối '+s.name,passwordHash:s.key==='nang-mong'?'PRESERVE_VALID_HUMAN_PASSWORD':'SYNTHETIC-NO-LOGIN',isActive:s.key==='nang-mong',deletedAt:null});
    put('serviceCategory',{id:s.categoryId,businessId:s.businessId});
    for(const v of s.services) put('service',{id:v.id,branchId:s.branchId,categoryId:s.categoryId});
    for(const v of s.staff) put('staffProfile',{id:v.id,branchId:s.branchId});
  }
  put('district',{id:original.id('district:Thủ Đức'),name:'Thủ Đức',provinceId:'province'}); put('province',{id:'province',code:'HCM'});
  put('auditLog',{id:seed.ORIGINAL_AUDIT,action:'DEVELOPMENT_SHOWCASE_SEED',entityId:original.SCOPE,metadata:{scope:original.SCOPE,salons:salons.map(s=>({businessId:s.businessId,branchId:s.branchId}))}});
  put('user',{id:'real-user',email:'actual@example.invalid',passwordHash:'DO_NOT_CHANGE',fullName:'Actual'});
  for(const id of seed.PROTECTED.slice(0,3)) put('booking',{id,status:'CONFIRMED',version:2,startAt:new Date('2026-10-21T02:30Z'),endAt:new Date('2026-10-21T04:45Z')});
  put('appointmentChangeRequest',{id:seed.PROTECTED[3],bookingId:seed.PROTECTED[0],status:'APPROVED'});
  put('promotion',{id:'existing-promotion',name:'Preserve all original promotions'});
  function match(row,where) { return Object.entries(where).every(([k,v])=>v && typeof v==='object'?match(row,v):row[k]===v); }
  let readOnly=false;
  const tx=new Proxy({
    $executeRawUnsafe:async text=>{sql.push(text); if(text==='SET TRANSACTION READ ONLY') readOnly=true;if(text==='SET CONSTRAINTS ALL IMMEDIATE')hooks.onConstraints?.(tables);},
    $queryRawUnsafe:async text=>{sql.push(text); return text.includes('current_database')?[{database:seed.DATABASE}]:[];},
  },{get(target,model){
    if(model in target) return target[model];
    const rows=()=>tables[model]||=[];
    return {
      findUnique:async({where})=>clone(rows().find(r=>match(r,where))||null),
      findMany:async()=>clone(rows()),
      count:async({where})=>rows().filter(r=>match(r,where)).length,
      create:async({data})=>{assert.equal(readOnly,false,'write in READ ONLY');assert.ok(data.id || !['staffService','comboService','promotionService','promotionCombo','customerSavedService'].every(m=>m!==model));writes.push({model,kind:'create',data:clone(data)});rows().push(clone(data));return clone(data);},
      update:async({where,data})=>{assert.equal(readOnly,false,'write in READ ONLY');const row=rows().find(r=>match(r,where));assert.ok(row);for(const [key,value] of Object.entries(data)) row[key]=value && typeof value==='object' && 'increment' in value?(row[key]||0)+value.increment:clone(value);writes.push({model,kind:'update',where:clone(where),data:clone(data)});return clone(row);},
    };
  }});
  const db={$transaction:async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');const before=clone(tables);readOnly=false;try{return await fn(tx);}catch(error){for(const k of Object.keys(tables)) delete tables[k];Object.assign(tables,before);throw error;}}};
  const receipt={scope:original.SCOPE,database:seed.DATABASE,mode:'APPLY',salons:salons.map(s=>({businessId:s.businessId,branchId:s.branchId,serviceIds:s.services.map(v=>v.id)}))};
  return {db,tables,writes,sql,receipt,roles};
}
function finalRows(p) {
  const rows=[];
  for(const op of p.ops) {
    if(!op.update) rows.push({model:op.model,...clone(op.data)});
    else {const row=rows.find(r=>r.model===op.model && r.id===op.where.id);assert.ok(row);for(const [k,v] of Object.entries(op.data)) row[k]=v && typeof v==='object' && 'increment' in v?(row[k]||0)+v.increment:v;}
  }
  return rows;
}
test('guards reject production, remote/other DB, stage overrides and missing acknowledgements',()=>{
  seed.guard(env);
  for(const patch of [{NODE_ENV:'production'},{NODE_ENV:'test'},{POSTGRES_DB:'postgres'},{OWNER_SHOWCASE_SCOPE:undefined},{SHOWCASE_SCOPE:''},{DATABASE_URL:env.DATABASE_URL+'#other'},{DATABASE_URL:env.DATABASE_URL+'?options=unsafe'},{DATABASE_URL:env.DATABASE_URL.replace('127.0.0.1','remote.invalid')},{DATABASE_URL:env.DATABASE_URL.replace(seed.DATABASE,'other')},{DATABASE_URL:env.DATABASE_URL.replace('55448','5432')}]) assert.throws(()=>seed.guard({...env,...patch}));
});
test('deterministic IDs, bounded catalog, no protected ID in any mutation',()=>{
  const p=seed.plan(); assert.deepEqual(p,seed.plan());
  assert.equal(p.counts.booking,19); assert.equal(p.counts.bookingService,22);assert.equal(p.counts.user,5);assert.equal(p.counts.staffService,18); assert.equal(p.counts.staffImage,27);
  assert.equal(p.counts.recurringBookingPlan,3);assert.equal(p.counts.promotion,8);assert.equal(p.activations.length,7);
  assert.equal(new Set(p.ops.filter(o=>!o.update && o.data.id).map(o=>o.data.id)).size,p.ops.filter(o=>!o.update && o.data.id).length);
  assert.ok(!p.ops.some(o=>seed.PROTECTED.some(id=>JSON.stringify(o).includes(id))));
  assert.ok(!p.activations.some(a=>a.id===original.id('nang-mong:owner-user')));
  assert.ok(!p.ops.some(o=>['businessDocument','branchDocument','review','bookingViolationEvent','customerBookingPolicy','userSession'].includes(o.model)));
  assert.ok(p.ops.filter(o=>o.model==='serviceImage').every(o=>o.data.imageType==='PROMOTIONAL' && !o.data.consentSubjectId));
  const hasMutation=p.ops.some(o=>o.update && !['booking','bookingService','appointmentChangeRequest','recurringBookingPlan'].includes(o.model));assert.equal(hasMutation,false);
});
test('state chains seal purchased units, aggregate prices and versions, preserve approved proposal prices',()=>{
  const p=seed.plan(), rows=finalRows(p), bs=rows.filter(r=>r.model==='booking'), items=rows.filter(r=>r.model==='bookingService');
  assert.deepEqual([...new Set(bs.map(b=>b.status))].sort(),['CANCELLED','CHECKED_IN','COMPLETED','CONFIRMED','EXPIRED','NO_SHOW','PENDING','REJECTED']);
  for(const b of bs) {
    const parts=items.filter(i=>i.bookingId===b.id), histories=rows.filter(r=>r.model==='bookingStatusHistory' && r.bookingId===b.id);
    assert.equal(parts.reduce((n,i)=>n+i.priceOriginalSnapshot,0),b.totalOriginalAmount);
    assert.equal(parts.reduce((n,i)=>n+i.discountSnapshot,0),b.totalDiscountAmount);
    assert.equal(b.totalEstimatedAmount,b.totalOriginalAmount-b.totalDiscountAmount);
    assert.equal(Math.min(...parts.map(i=>+i.startAt)),+b.startAt);assert.equal(Math.max(...parts.map(i=>+i.endAt)),+b.endAt);
    for(const i of parts) assert.equal(+i.endAt-+i.startAt,i.durationSnapshot*60000);
    assert.equal(histories[0].toStatus,'PENDING');assert.equal(histories.at(-1).toStatus,b.status);
    const itemPos=p.ops.findIndex(o=>o.model==='bookingService' && o.data.bookingId===b.id),sealPos=p.ops.findIndex(o=>o.model==='bookingStatusHistory' && o.data.bookingId===b.id); assert.ok(itemPos<sealPos);
    for(let i=1;i<histories.length;i++){assert.equal(histories[i].fromStatus,histories[i-1].toStatus);assert.ok(histories[i].occurredAt>=histories[i-1].occurredAt);}
  }
  const approved=rows.find(r=>r.model==='appointmentChangeRequest' && r.status==='APPROVED');
  const moved=bs.find(b=>b.id===approved.bookingId);assert.equal(+moved.startAt,+approved.proposedStartAt);assert.equal(moved.version,2);
  for(const status of ['PENDING','REJECTED']) {const r=rows.find(r=>r.model==='appointmentChangeRequest' && r.status===status);assert.notEqual(+bs.find(b=>b.id===r.bookingId).startAt,+r.proposedStartAt);}
  assert.ok(items.some(i=>i.variantId)); assert.ok(items.some(i=>i.comboId));assert.ok(items.some(i=>i.unitOrdinal===1));assert.ok(items.some(i=>i.discountSnapshot>0));
});
test('active fixtures never overlap customer/staff; all slots within new branch hours and away from exceptions',()=>{
  const rows=finalRows(seed.plan()), bookings=rows.filter(r=>r.model==='booking'), active=bookings.filter(b=>['PENDING','CONFIRMED','CHECKED_IN'].includes(b.status)),items=rows.filter(r=>r.model==='bookingService');
  const overlaps=(a,b)=>+a.startAt<+b.endAt && +b.startAt<+a.endAt;
  for(const a of active) for(const b of active) if(a.id!==b.id && a.customerId===b.customerId) assert.equal(overlaps(a,b),false);
  const activeIds=new Set(active.map(b=>b.id)),activeItems=items.filter(i=>activeIds.has(i.bookingId));
  for(const a of activeItems) for(const b of activeItems) if(a.id!==b.id && a.staffId===b.staffId) assert.equal(overlaps(a,b),false);
  for(const item of items) {
    const local=new Date(+item.startAt+420*60000),end=new Date(+item.endAt+420*60000),minute=local.getUTCHours()*60+local.getUTCMinutes();
    assert.ok(minute>=540);assert.ok(end.getUTCHours()*60+end.getUTCMinutes()<=1200);
    for(const holiday of rows.filter(r=>r.model==='branchHoliday')) assert.notEqual(local.toISOString().slice(0,10),holiday.date.toISOString().slice(0,10));
    for(const leave of rows.filter(r=>r.model==='staffTimeOff' && r.staffId===item.staffId)) assert.equal(+item.startAt<+leave.endsAt && +leave.startsAt<+item.endAt,false);
  }
});
test('three finite recurring recipes use calendar month anchor and activate only after sealed occurrences',()=>{
  const p=seed.plan(),rows=finalRows(p);
  for(const plan of rows.filter(r=>r.model==='recurringBookingPlan')) {
    const occurrences=rows.filter(r=>r.model==='booking' && r.recurringPlanId===plan.id).sort((a,b)=>a.occurrenceOrdinal-b.occurrenceOrdinal);
    assert.equal(occurrences.length,2);assert.equal(plan.status,'ACTIVE');
    occurrences.forEach((b,j)=>{let date=new Date(plan.anchorDate);if(plan.frequency==='MONTHLY')date=seed.calendarMonth(date,j);else date.setUTCDate(date.getUTCDate()+j*(plan.frequency==='WEEKLY'?7:14));assert.equal(+b.startAt,+date+3*3600000);assert.ok(rows.filter(r=>r.model==='bookingService' && r.bookingId===b.id).every(i=>i.staffId===plan.staffId));});
    const activation=p.ops.findIndex(o=>o.update && o.model==='recurringBookingPlan' && o.where.id===plan.id);for(const b of occurrences)assert.ok(p.ops.findIndex(o=>o.model==='bookingStatusHistory' && o.data.bookingId===b.id)<activation);
  }
});
test('promotion matrix, illustrations and fixture labels remain honest',()=>{
  const p=seed.plan(),rows=finalRows(p), promos=rows.filter(r=>r.model==='promotion');
  assert.deepEqual([...new Set(promos.map(p=>p.targetMode+':'+p.type))].sort(),['ALL:FIXED','ALL:PERCENT','SELECTED:FIXED','SELECTED:PERCENT']);
  assert.ok(promos.every(p=>p.value>0 && p.endsAt>p.startsAt && p.branchId===seed.id('branch:thao-dien')));
  assert.ok(promos.some(p=>!p.active));assert.ok(promos.some(p=>p.endsAt<new Date('2026-10-20')));assert.ok(promos.some(p=>p.startsAt>new Date('2026-10-20')));
  for(const asset of p.assets){assert.equal(asset.sha256,require('node:crypto').createHash('sha256').update(fs.readFileSync(asset.asset)).digest('hex'));assert.match(asset.label,/illustration/);}
  assert.ok(rows.filter(r=>r.model==='mediaFile').every(m=>m.purpose==='PROMOTIONAL' && m.visibility==='PUBLIC'));
  assert.match(p.label,/not API workflow/);
});
test('calendar recurrence clamps month end like PostgreSQL and exceptions remain beyond every occurrence',()=>{
  assert.equal(seed.calendarMonth(new Date('2027-01-31'),1).toISOString().slice(0,10),'2027-02-28');
  assert.equal(seed.calendarMonth(new Date('2028-01-31'),1).toISOString().slice(0,10),'2028-02-29');
  for(const anchor of ['2027-01-08','2028-01-08','2026-08-08','2026-10-20']) {
    const rows=finalRows(seed.plan({anchor})),end=Math.max(...rows.filter(r=>r.model==='booking').map(b=>+b.endAt));
    assert.ok(rows.filter(r=>r.model==='branchHoliday').every(h=>+h.date>end));
    assert.ok(rows.filter(r=>r.model==='staffTimeOff').every(h=>+h.startsAt>end));
  }
});
test('natural UI copy and readable booking codes retain disclosure in audit/report and one branch note',()=>{
  const p=seed.plan(),rows=finalRows(p);
  const uiKeys=['name','fullName','title','body','description','bio','note','reason','reviewNote','bookingCode'];
  for(const row of rows) for(const key of uiKeys) if(row[key] && !(row.model==='branch' && key==='reviewNote')) assert.ok(!/SYNTHETIC|DEVELOPMENT|API workflow|addon-v2|\(hư cấu\)|minh họa|BB-ADDON-V2/i.test(row[key]),`${row.model}.${key}`);
  for(const b of rows.filter(r=>r.model==='booking'))assert.match(b.bookingCode,/^LH-\d{6}-[A-F0-9]{6}$/);
  assert.equal(new Set(rows.filter(r=>r.model==='booking').map(b=>b.bookingCode)).size,19);
  assert.match(rows.find(r=>r.model==='branch').reviewNote,/hư cấu/);assert.match(p.label,/SYNTHETIC/);
});
test('pending hold is fresh at asOf and check-in uses the most recent operating window',()=>{
  for(const asOf of ['2026-10-20T14:09:42.000Z','2026-10-20T03:00:00.000Z','2026-10-20T00:30:00.000Z']) {
    const rows=finalRows(seed.plan({anchor:asOf.slice(0,10),asOf})),pending=rows.find(r=>r.model==='booking' && r.status==='PENDING'),checked=rows.find(r=>r.model==='booking' && r.status==='CHECKED_IN');
    assert.equal(+pending.createdAt,+new Date(asOf));assert.equal(+pending.pendingExpiresAt,+new Date(asOf)+900000);assert.ok(pending.startAt>new Date(asOf));
    assert.ok(checked.startAt<=new Date(asOf));assert.ok(+new Date(asOf)-+checked.startAt<86400000);
    const event=rows.find(r=>r.model==='bookingStatusHistory' && r.bookingId===checked.id && r.toStatus==='CHECKED_IN');assert.ok(event.occurredAt<=new Date(asOf));
  }
});
test('quote-time promotion snapshots use best single offer and preserve prices across reschedule',()=>{
  const rows=finalRows(seed.plan()),combo=rows.find(r=>r.model==='booking' && r.comboId),variantItem=rows.find(r=>r.model==='bookingService' && r.variantId);
  assert.equal(combo.totalOriginalAmount,420000);assert.equal(combo.totalDiscountAmount,75600);assert.equal(combo.totalEstimatedAmount,344400);
  assert.equal(variantItem.priceOriginalSnapshot,360000);assert.equal(variantItem.discountSnapshot,43200);
  const approved=rows.find(r=>r.model==='appointmentChangeRequest' && r.status==='APPROVED'),booking=rows.find(r=>r.model==='booking' && r.id===approved.bookingId);assert.equal(booking.totalEstimatedAmount,145000);
  const completed=rows.find(r=>r.model==='booking' && r.status==='COMPLETED');assert.equal(completed.totalDiscountAmount,0);
});
test('default DB mode is READ ONLY with zero row/file writes and masked reports',async()=>{
  const f=fixture(),before=clone(f.tables), report=await seed.run(f.db,{env,receipt:f.receipt});
  assert.equal(f.sql[0],'SET TRANSACTION READ ONLY');assert.equal(report.mode,'DRY_RUN');assert.equal(report.writes,0);assert.equal(f.writes.length,0);
  for(const [key,rows] of Object.entries(before)) assert.deepEqual(f.tables[key],rows);
  assert.equal(report.protected.booking.count,3);assert.ok(!JSON.stringify(report).includes('DO_NOT_CHANGE'));assert.ok(!JSON.stringify(report).includes('unused@'));
});
test('wrong actual DB, audit/receipt provenance, owner mutation and occupied addon IDs fail closed',async()=>{
  for(const change of [f=>f.tables.auditLog[0].metadata.scope='other',f=>f.receipt.salons[0].serviceIds.pop(),f=>f.tables.user[0].passwordHash='HUMAN_CHANGED',f=>f.tables.userRole=[{id:'unexpected',userId:f.tables.user[0].id}],f=>f.tables.booking.push({id:seed.id('booking:state:PENDING'),note:'occupied'})]) {
    const f=fixture();change(f);await assert.rejects(()=>seed.run(f.db,{env,receipt:f.receipt}));assert.equal(f.writes.length,0);
  }
  await assert.rejects(()=>seed.run({$transaction:async fn=>fn({$executeRawUnsafe:async()=>{},$queryRawUnsafe:async()=>[{database:'wrong'}]})},{env,receipt:fixture().receipt}),/Connected database/);
});
test('explicit apply refuses missing review/backup before credential hashing, file staging or row writes',async()=>{
  const f=fixture();await assert.rejects(()=>seed.run(f.db,{env,receipt:f.receipt,apply:true}),/Root must approve/);assert.equal(f.writes.length,0);
  const report=await seed.run(f.db,{env,receipt:f.receipt});
  await assert.rejects(()=>seed.run(f.db,{env:{...env,OWNER_SHOWCASE_REVIEW_HASH:report.reviewHash},receipt:f.receipt,apply:true}),/backup SHA256/);assert.equal(f.writes.length,0);
});
test('memory apply protects existing rows, journals and replay preserves human mutations with no writes',async()=>{
  const f=fixture(),asOf=new Date(Date.now()-1000).toISOString(),anchor=asOf.slice(0,10),root=fs.mkdtempSync(path.join(os.tmpdir(),'owner-addon-unit-'));
  const credentials={OWNER_SHOWCASE_CUSTOMER_PASSWORD:'Unit-customer-only-2026',OWNER_SHOWCASE_OWNER_PASSWORD:'Unit-owner-only-2026',OWNER_SHOWCASE_RECEPTIONIST_PASSWORD:'Unit-reception-only-2026'};
  try {
    const dry=await seed.run(f.db,{env,receipt:f.receipt,anchor,asOf});
    const options={env:{...env,...credentials,OWNER_SHOWCASE_REVIEW_HASH:dry.reviewHash,OWNER_SHOWCASE_BACKUP_SHA256:'a'.repeat(64)},receipt:f.receipt,anchor,asOf,storageRoot:root,apply:true};
    const before=clone(f.tables),report=await seed.run(f.db,options);assert.equal(report.mode,'APPLY');assert.ok(report.writes>0);
    for(const model of ['booking','promotion','appointmentChangeRequest'])for(const row of before[model])assert.deepEqual(f.tables[model].find(r=>r.id===row.id),row);
    assert.deepEqual(f.tables.user.find(r=>r.id===original.id('nang-mong:owner-user')),before.user.find(r=>r.id===original.id('nang-mong:owner-user')));
    const u=f.tables.user.find(r=>r.id===seed.id('customer:0')),parts=u.passwordHash.split('$');
    assert.equal(scryptSync(credentials.OWNER_SHOWCASE_CUSTOMER_PASSWORD,parts[4],64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex'),parts[5]);
    const journal=f.tables.auditLog.find(r=>r.id===seed.id('receipt'));assert.ok(journal);assert.ok(!JSON.stringify(journal).includes(credentials.OWNER_SHOWCASE_CUSTOMER_PASSWORD));
    f.tables.booking.find(b=>b.id===seed.id('booking:state:PENDING')).status='CONFIRMED';u.fullName='Human changed name';u.passwordHash='HUMAN_CHANGED_PASSWORD';
    f.tables.bookingService[0].staffId=seed.id('staff:2');
    const count=f.writes.length,replay=await seed.run(f.db,options);assert.equal(replay.writes,0);assert.equal(f.writes.length,count);assert.equal(replay.preservedHumanMutations.length,3);assert.equal(u.fullName,'Human changed name');assert.equal(replay.mediaStorageVerified,true);
    f.tables.user.find(r=>r.id===seed.id('customer:0')).email='collision@example.invalid';await assert.rejects(()=>seed.run(f.db,options),/Ownership collision/);
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});
test('missing journal member refuses repair',async()=>{
  const f=fixture(); const p=seed.plan({roles:f.roles});
  f.tables.auditLog.push({id:seed.id('receipt'),action:'DEVELOPMENT_OWNER_SHOWCASE_ADDON',entityId:seed.SCOPE,metadata:{reviewHash:seed.reviewHash(p),rows:[]}});
  await assert.rejects(()=>seed.run(f.db,{env,receipt:f.receipt}),/Incomplete or different ownership journal/);assert.equal(f.writes.length,0);
});
test('deferred constraint and protected-row failure roll back the memory transaction with no success journal',async()=>{
  for(const fail of [()=>{throw Error('simulated deferred constraint failure');},tables=>{tables.user.find(u=>u.id==='real-user').fullName='Unexpected mutation';}]) {
    const f=fixture({onConstraints:fail}),asOf=new Date(Date.now()-1000).toISOString(),anchor=asOf.slice(0,10),root=fs.mkdtempSync(path.join(os.tmpdir(),'owner-addon-failure-unit-'));
    try {
      const dry=await seed.run(f.db,{env,receipt:f.receipt,anchor,asOf}),before=clone(f.tables);
      await assert.rejects(()=>seed.run(f.db,{env:{...env,OWNER_SHOWCASE_REVIEW_HASH:dry.reviewHash,OWNER_SHOWCASE_BACKUP_SHA256:'a'.repeat(64),OWNER_SHOWCASE_CUSTOMER_PASSWORD:'Unit-customer-only-2026',OWNER_SHOWCASE_OWNER_PASSWORD:'Unit-owner-only-2026',OWNER_SHOWCASE_RECEPTIONIST_PASSWORD:'Unit-reception-only-2026'},receipt:f.receipt,anchor,asOf,apply:true,storageRoot:root}),/constraint failure|Protected user changed/);
      assert.deepEqual(f.tables,before);assert.ok(!f.tables.auditLog.some(a=>a.id===seed.id('receipt')));
    } finally {fs.rmSync(root,{recursive:true,force:true});}
  }
});
