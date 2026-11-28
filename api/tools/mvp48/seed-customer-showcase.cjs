#!/usr/bin/env node
'use strict';
// Root executes this file only after reviewing the dry-run and backing up the
// exact preview. This module has no import-time side effects or DB fallback.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const content=require('./customer-showcase-content.cjs');
const inventory=require('./customer-showcase-fixture-inventory.json');
const DATABASE='mvp48_api_preview_20261016a',SCOPE='beautybook-customer-showcase-v1';
const root=path.resolve(__dirname,'../..');
function id(key){const h=createHash('sha256').update(SCOPE+':'+key).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;}
function guard(env){
  assert.notEqual(env.NODE_ENV,'production','Never production');
  assert.equal(env.POSTGRES_DB,'beautybook_mvp48_dev','Dedicated development container required');
  assert.ok(env.DATABASE_URL,'Explicit DATABASE_URL required (no fallback)');
  const url=new URL(env.DATABASE_URL);
  assert.ok(['postgres:','postgresql:'].includes(url.protocol));
  assert.equal(decodeURIComponent(url.pathname.slice(1)),DATABASE,'Exact preview database required');
  assert.ok(['host.docker.internal','127.0.0.1','localhost'].includes(url.hostname),'Local development host only');
  assert.equal(url.port,'55448','Dedicated preview port required');
  assert.equal(url.search,'','Connection overrides are forbidden');
  assert.equal(env.SHOWCASE_SCOPE,DATABASE,'Explicit scope acknowledgement required');
}
function readManifestIds(dir=path.join(root,'.local/mvp48')){
  const ids=new Set();
  if(!fs.existsSync(dir))return ids;
  function walk(value){if(!value||typeof value!=='object')return;for(const [key,v]of Object.entries(value)){if((/^(businessId|secondBusinessId|foreignBusinessId)$/.test(key))&&typeof v==='string')ids.add(v);if(key==='business'&&v?.id)ids.add(v.id);if(key==='businessIds'&&Array.isArray(v))v.forEach(x=>ids.add(x));walk(v);}}
  for(const name of fs.readdirSync(dir).filter(n=>/fixture.*\.json$/.test(n))){const value=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8').replace(/^\uFEFF/,''));if(/synthetic|TEST ONLY/i.test(value.scope||''))walk(value);}
  return ids;
}
function expectedFixtureEmail(ref){
  const match=/^test-only-(web|second|foreign)-([a-f0-9-]{36})$/.exec(ref.slug);
  if(!match)return null;
  return match[1]==='foreign'?`foreign-${match[2]}@example.invalid`:`web-bus-${match[2]}@example.invalid`;
}
function fixtureOwned(ref,row,manifestIds){
  if(!row||row.id!==ref.id||row.ownerId!==ref.ownerId||row.name!==ref.name||row.slug!==ref.slug||row.owner.userId!==ref.userId)return false;
  const user=row.owner.user;
  if(!user.email.endsWith('@example.invalid')||!user.fullName.startsWith('TEST ONLY'))return false;
  const expected=expectedFixtureEmail(ref);
  const seeded=expected&&[expected,expected.replace('web-bus-','test-only-web-business_owner-')].includes(user.email)
    && ['TEST ONLY Web browser business','TEST ONLY Web second business','TEST ONLY foreign Business'].includes(ref.name);
  // A prior admin-browser-fixtures.cjs run was replaced by its newer manifest.
  // Root's actual public API identified this single remaining approved tenant;
  // the pre-apply capture records its exact ID/slug/name/profile/account chain.
  // This exception deliberately does not authorize other Admin review names.
  const recoveredAdminFixture=ref.id==='5811d6ad-4531-4ed4-b68d-e8fefbf9b5a7'
    && ref.slug==='salon-0cff69f5-73be-443a-be28-eb1b90699a74'
    && ref.name==='TEST ONLY Admin review 456dc75b-a369-420c-ae13-e97fac00e2a0 0'
    && ref.ownerId==='9d42f0eb-a2f5-440b-b8f8-bff30c7d98ca'
    && ref.userId==='147bfd3e-7358-4a5e-80ff-11b0f10df497'
    && user.email==='web-bus-dba0fb0c-fdf1-410c-af12-45e7be315259@example.invalid'
    && user.fullName==='TEST ONLY Web BUSINESS_OWNER';
  // Arbitrary test-looking names alone never authorize an archive. API-created
  // fixture tenants require BOTH exact captured ownership and local manifest ID.
  return Boolean(seeded||recoveredAdminFixture||manifestIds.has(ref.id));
}
function rows(now=new Date()){
  const base=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
  return content.salons.map((salon,index)=>({ ...salon,index,businessId:id(salon.key+':business'),branchId:id(salon.key+':branch'),ownerUserId:id(salon.key+':owner-user'),ownerId:id(salon.key+':owner'),categoryId:id(salon.key+':category'),districtId:id('district:'+salon.district),
    staff:Array.from({length:3},(_,j)=>({id:id(salon.key+':staff:'+j),name:content.names[(index*2+j)%content.names.length],bio:`Chuyên viên ${salon.category.toLowerCase()}, chú trọng tư vấn và thao tác theo lựa chọn của khách. Trao đổi kỹ về mức độ thoải mái trong suốt buổi chăm sóc.`})),
    services:salon.services.map((s,j)=>({...s,id:id(salon.key+':service:'+j),variantId:id(salon.key+':variant:'+j)})),
    reviews:content.voices.map(([rating,template],j)=>({id:id(salon.key+':review:'+j),userId:id(salon.key+':customer-user:'+j),customerId:id(salon.key+':customer:'+j),bookingId:id(salon.key+':booking:'+j),itemId:id(salon.key+':item:'+j),rating,index:j,serviceIndex:j%salon.services.length,staffIndex:j%3,name:content.names[(index+j)%content.names.length],comment:template.replaceAll('{service}',salon.services[j%salon.services.length].name).replaceAll('{staff}',content.names[(index*2+j%3)%content.names.length]),startAt:new Date(base-(35+index*8+j)*86400000+3*3600000)}))
  })).map(s=>{for(const r of s.reviews){while(r.startAt.getUTCDay()===r.staffIndex+1)r.staffIndex=(r.staffIndex+1)%3;r.comment=content.voices[r.index][1].replaceAll('{service}',s.services[r.serviceIndex].name).replaceAll('{staff}',s.staff[r.staffIndex].name);}return s;});
}
async function archivePlan(db,manifestIds){
  const businesses=[],skipped=[];
  for(const ref of inventory.businesses){const row=await db.business.findUnique({where:{id:ref.id},include:{owner:{include:{user:true}}}});if(fixtureOwned(ref,row,manifestIds))businesses.push({id:row.id,ownerId:row.ownerId,alreadyArchived:Boolean(row.deletedAt)});else if(row)skipped.push(row.id);}
  const allowed=new Set(businesses.map(x=>x.id)),districts=[];
  for(const ref of inventory.districts){
    const row=await db.district.findUnique({where:{id:ref.id},include:{branch_district:{select:{businessId:true}}}});
    if(row&&row.code===ref.code&&row.name===ref.name&&/^test-only-[a-f0-9-]{36}$/.test(row.code)&&row.name==='TEST ONLY Web district'&&row.branch_district.every(b=>allowed.has(b.businessId)))districts.push({id:row.id,code:row.code});
  }
  return {businesses,districts,skipped};
}
async function ensure(tx,model,data){
  const prior=await tx[model].findUnique({where:{id:data.id}});
  if(prior){
    // IDs are deterministic but do not authorize overwriting an occupied ID.
    for(const [key,value]of Object.entries(data)){
      if(value===undefined)continue;
      const actual=prior[key];
      const normalized=actual instanceof Date?actual.toISOString():typeof actual==='object'&&actual!==null&&'toNumber' in actual?actual.toNumber():actual;
      assert.deepEqual(normalized,value instanceof Date?value.toISOString():value,`Existing ${model}.${key} differs for ${data.id}; refusing overwrite`);
    }
    return prior;
  }
  return tx[model].create({data});
}
async function media(tx,salon,storageRoot,apply){
  const asset=require('../../tests/workspace.cjs').webPath('public/images/beautybook/categories',salon.art+'-editorial-960.webp');
  const bytes=fs.readFileSync(asset),sha256=createHash('sha256').update(bytes).digest('hex'),mediaId=id(salon.key+':media'),storageKey=id(salon.key+':media-bytes')+'.bin';
  if(apply){
    assert.ok(storageRoot&&path.isAbsolute(storageRoot),'Explicit SHOWCASE_MEDIA_ROOT required');
    fs.mkdirSync(storageRoot,{recursive:true,mode:0o700});const target=path.join(storageRoot,storageKey);
    // Immutable, content-verified local bytes. A rollback can leave only these
    // harmless unlinked editorial files, never a broken committed media link.
    if(fs.existsSync(target))assert.equal(createHash('sha256').update(fs.readFileSync(target)).digest('hex'),sha256,'Media key collision');
    else fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600});
    await ensure(tx,'mediaFile',{id:mediaId,businessId:salon.businessId,branchId:salon.branchId,uploaderId:salon.ownerUserId,purpose:'PROMOTIONAL',visibility:'PUBLIC',storageKey,mimeType:'image/webp',sizeBytes:bytes.length,sha256});
    await ensure(tx,'branchImage',{id:id(salon.key+':branch-image'),branchId:salon.branchId,mediaId,active:true,sortOrder:0});
    for(const service of salon.services)await ensure(tx,'serviceImage',{id:id(service.id+':image'),serviceId:service.id,mediaId,imageType:'PROMOTIONAL',visibility:'PUBLIC',sortOrder:0});
    await ensure(tx,'comboImage',{id:id(salon.key+':combo-image'),comboId:id(salon.key+':combo'),mediaId,active:true,sortOrder:0});
  }
  return {asset:path.relative(root,asset),sha256,mediaId,storageKey};
}
async function seedSalon(tx,s,now,storageRoot){
  await ensure(tx,'user',{id:s.ownerUserId,email:s.key+'@showcase.example.invalid',fullName:'Điều phối '+s.name,passwordHash:'SYNTHETIC-NO-LOGIN',isActive:false});
  await ensure(tx,'businessOwnerProfile',{id:s.ownerId,userId:s.ownerUserId});
  await ensure(tx,'business',{id:s.businessId,ownerId:s.ownerId,name:s.name,slug:'showcase-'+s.key,description:s.description,status:'APPROVED',reviewNote:'Fictional DEVELOPMENT showcase; not real approval evidence.'});
  const province=await tx.province.findUniqueOrThrow({where:{code:'HCM'}});
  await ensure(tx,'district',{id:s.districtId,provinceId:province.id,code:'showcase-'+s.key,name:s.district});
  await ensure(tx,'branch',{id:s.branchId,businessId:s.businessId,districtId:s.districtId,name:s.name+' · '+s.district,address:'Khu vực '+s.street+', '+s.district+', TP. Hồ Chí Minh',status:'APPROVED',reviewNote:'Fictional DEVELOPMENT location; no real street number or business claim.'});
  await ensure(tx,'branchBookingPolicy',{id:id(s.key+':policy'),branchId:s.branchId,leadTimeMinutes:60,bookingHorizonDays:60,pendingHoldMinutes:15,cancellationHours:2,rescheduleHours:2,confirmationMode:'MANUAL',maxFutureBookings:12,maxPendingBookings:3});
  for(let day=0;day<7;day++)await ensure(tx,'branchWorkingHour',{id:id(s.key+':hours:'+day),branchId:s.branchId,dayOfWeek:day,isOff:false,openMinute:540,closeMinute:1200});
  await ensure(tx,'serviceCategory',{id:s.categoryId,businessId:s.businessId,name:s.category,slug:s.art});
  for(const service of s.services){
    const {variantId,...data}=service;
    await ensure(tx,'service',{...data,branchId:s.branchId,categoryId:s.categoryId,isBookable:true,status:'ACTIVE'});
    await ensure(tx,'serviceVariant',{id:variantId,serviceId:service.id,code:'EXTENDED',name:'Chăm sóc kỹ hơn',price:service.price+80000,durationMinutes:service.durationMinutes+15,active:true});
  }
  for(const [j,staff]of s.staff.entries()){
    await ensure(tx,'staffProfile',{...staff,branchId:s.branchId,isBookable:true,publicVisible:true,status:'ACTIVE'});
    for(const service of s.services){const where={staffId_serviceId:{staffId:staff.id,serviceId:service.id}};if(!await tx.staffService.findUnique({where}))await tx.staffService.create({data:{staffId:staff.id,serviceId:service.id,active:true}});}
    for(let day=0;day<7;day++){
      const off=day===(j+1);
      await ensure(tx,'staffWorkingHour',{id:id(staff.id+':hours:'+day),staffId:staff.id,dayOfWeek:day,isOff:off,startMinute:off?null:540,endMinute:off?null:1140});
    }
  }
  const comboId=id(s.key+':combo');
  await ensure(tx,'combo',{id:comboId,branchId:s.branchId,name:'Một buổi dành cho mình',description:s.services[0].name+' kết hợp '+s.services[1].name+'. Giá niêm yết cho hai dịch vụ, chưa áp dụng ưu đãi.',price:s.services[0].price+s.services[1].price-30000,active:true});
  for(const [j,service]of s.services.slice(0,2).entries()){const where={comboId_serviceId:{comboId,serviceId:service.id}};if(!await tx.comboService.findUnique({where}))await tx.comboService.create({data:{comboId,serviceId:service.id,quantity:1,sortOrder:j}});}
  const promotionId=id(s.key+':promotion');
  if(!await tx.promotion.findUnique({where:{id:promotionId}})){
    await tx.promotion.create({data:{id:promotionId,businessId:s.businessId,branchId:s.branchId,name:'Tháng chăm sóc bản thân · giảm 10%',type:'PERCENT',value:10,startsAt:new Date(+now-86400000),endsAt:new Date(+now+60*86400000),active:true,autoApply:true,targetMode:'SELECTED'}});
    for(const service of s.services.slice(0,2))await tx.promotionService.create({data:{promotionId,serviceId:service.id}});
    await tx.promotionCombo.create({data:{promotionId,comboId}});
  }
  for(const r of s.reviews){
    const existing=await tx.review.findUnique({where:{id:r.id}});
    if(existing){assert.equal(existing.bookingId,r.bookingId);assert.equal(existing.customerId,r.customerId);assert.equal(existing.comment,r.comment);continue;}
    const service=s.services[r.serviceIndex],staff=s.staff[r.staffIndex],endAt=new Date(+r.startAt+service.durationMinutes*60000);
    await ensure(tx,'user',{id:r.userId,email:s.key+'-'+r.index+'@showcase.example.invalid',fullName:r.name,passwordHash:'SYNTHETIC-NO-LOGIN',isActive:true});
    await ensure(tx,'customerProfile',{id:r.customerId,userId:r.userId,note:content.provenance});
    await tx.booking.create({data:{id:r.bookingId,bookingCode:'BB-SHOWCASE-'+s.key+'-'+r.index,branchId:s.branchId,customerId:r.customerId,startAt:r.startAt,endAt,status:'PENDING',pendingExpiresAt:new Date(+r.startAt+900000),totalOriginalAmount:service.price,totalDiscountAmount:0,totalEstimatedAmount:service.price,note:'Synthetic DEVELOPMENT historical visit; not a real appointment.',createdAt:new Date(+r.startAt-86400000)}});
    await tx.bookingService.create({data:{id:r.itemId,bookingId:r.bookingId,serviceId:service.id,staffId:staff.id,categorySnapshotId:s.categoryId,selectionOrder:0,unitOrdinal:0,startAt:r.startAt,endAt,serviceNameSnapshot:service.name,categoryNameSnapshot:s.category,durationSnapshot:service.durationMinutes,priceOriginalSnapshot:service.price,discountSnapshot:0,priceFinalSnapshot:service.price}});
    await tx.bookingContact.create({data:{id:id(r.bookingId+':contact'),bookingId:r.bookingId,name:r.name,phone:'0000000000'}});
    await tx.bookingStatusHistory.create({data:{id:id(r.bookingId+':PENDING'),bookingId:r.bookingId,toStatus:'PENDING',actorId:r.userId,reason:'Synthetic development fixture creation',occurredAt:new Date(+r.startAt-86400000)}});
    let prior='PENDING';
    for(const [j,status]of ['CONFIRMED','CHECKED_IN','COMPLETED'].entries()){
      await tx.booking.update({where:{id:r.bookingId},data:{status,pendingExpiresAt:null,version:{increment:1}}});
      await tx.bookingStatusHistory.create({data:{id:id(r.bookingId+':'+status),bookingId:r.bookingId,fromStatus:prior,toStatus:status,actorId:s.ownerUserId,reason:'Synthetic development aggregate lifecycle',occurredAt:status==='COMPLETED'?endAt:new Date(+r.startAt+(j-1)*60000)}});prior=status;
    }
    await tx.review.create({data:{id:r.id,bookingId:r.bookingId,customerId:r.customerId,rating:r.rating,comment:r.comment,visibility:'PUBLIC',createdAt:new Date(+endAt+86400000)}});
    await tx.reviewServiceRating.create({data:{id:id(r.id+':rating'),reviewId:r.id,bookingServiceId:r.itemId,staffId:staff.id,rating:r.rating,comment:service.name+': '+r.comment,createdAt:new Date(+endAt+86400000)}});
  }
  await media(tx,s,storageRoot,true);
}
async function run(db,{apply=false,now=new Date(),storageRoot,manifestIds=readManifestIds()}={}){
  const identity=await db.$queryRawUnsafe('SELECT current_database() AS database');
  assert.equal(identity[0].database,DATABASE,'Connected database differs');
  return db.$transaction(async tx=>{
    if(!apply)await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    else await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(640482020)::text");
    const plan=await archivePlan(tx,manifestIds),salons=rows(now),existingUsers=await tx.user.findMany({orderBy:{id:'asc'}});
    const report={scope:SCOPE,database:DATABASE,mode:apply?'APPLY':'DRY_RUN',provenance:content.provenance,backup:'Root receipt: .local/showcase-backup/preview-before-showcase.dump SHA256 A663C98A774319480BBD56E6B71F469E3477B3E585CF69578DD2A583D7EF9E07',archive:plan,counts:{businesses:8,branches:8,services:48,variants:48,staff:24,combos:8,promotions:8,reviews:64,completedBookings:64,historyEvents:256},protectedExistingUsers:existingUsers.length,salons:salons.map(s=>({name:s.name,businessId:s.businessId,branchId:s.branchId,serviceIds:s.services.map(x=>x.id),reviewIds:s.reviews.map(x=>x.id)})),media:[]};
    for(const s of salons)report.media.push(await media(null,s,null,false));
    if(!apply)return report;
    assert.ok(storageRoot&&path.isAbsolute(storageRoot),'Explicit SHOWCASE_MEDIA_ROOT required');
    // All pre-existing users are protected, including synthetic fixture accounts.
    // No UPDATE user/profile/role/session or history deletion exists in this seed.
    const province=await tx.province.findUniqueOrThrow({where:{code:'HCM'}});
    if(province.name==='TEST ONLY HCM')await tx.province.update({where:{id:province.id},data:{name:'TP. Hồ Chí Minh'}});
    else assert.equal(province.name,'TP. Hồ Chí Minh','Unexpected HCM label; manual review required');
    if(plan.districts.length){
      await ensure(tx,'province',{id:id('archive-province'),code:'HCM_FIXTURE_ARCHIVE',name:'Lưu trữ địa bàn giả lập'});
      for(const district of plan.districts)await tx.district.update({where:{id:district.id},data:{provinceId:id('archive-province')}});
    }
    for(const b of plan.businesses)if(!b.alreadyArchived){
      await tx.business.update({where:{id:b.id},data:{deletedAt:now}});
      await tx.auditLog.create({data:{id:id('archive:'+b.id),action:'DEVELOPMENT_FIXTURE_ARCHIVE',entityType:'Business',entityId:b.id,businessId:b.id,metadata:{scope:SCOPE,provenance:'Exact captured fixture ID + ownership + local manifest or exact original seed tag',retained:'All accounts, bookings, contacts, reviews and history'}}});
    }
    for(const s of salons)await seedSalon(tx,s,now,storageRoot);
    const current=await tx.user.findMany({where:{id:{in:existingUsers.map(u=>u.id)}},orderBy:{id:'asc'}});
    assert.deepEqual(current,existingUsers,'Existing user rows changed; rolling back');
    const receiptId=id('receipt');
    if(!await tx.auditLog.findUnique({where:{id:receiptId}}))await tx.auditLog.create({data:{id:receiptId,action:'DEVELOPMENT_SHOWCASE_SEED',entityType:'DevelopmentFixture',entityId:SCOPE,metadata:{scope:SCOPE,provenance:content.provenance,counts:report.counts,salons:report.salons}}});
    return report;
  },{isolationLevel:'Serializable',timeout:180000,maxWait:10000});
}
async function main(){
  const flags=process.argv.slice(2);assert.ok(flags.every(x=>['--apply','--dry-run'].includes(x)),'Use --dry-run (default) or --apply');assert.ok(!(flags.includes('--apply')&&flags.includes('--dry-run')),'Choose one mode');guard(process.env);
  const stage=process.env.SHOWCASE_API_STAGE;assert.ok(stage&&path.isAbsolute(stage),'Explicit SHOWCASE_API_STAGE pointing to compiled NEW preview required');
  const {PrismaService}=await import(pathToFileURL(path.join(stage,'dist/prisma/prisma.service.js')));
  const provider=new PrismaService();try{const result=await run(provider.client,{apply:flags.includes('--apply'),storageRoot:process.env.SHOWCASE_MEDIA_ROOT});process.stdout.write(JSON.stringify(result,null,2)+'\n');}finally{await provider.onModuleDestroy();}
}
module.exports={id,guard,rows,fixtureOwned,expectedFixtureEmail,archivePlan,run,readManifestIds,DATABASE,SCOPE};
if(require.main===module)main().catch(e=>{process.stderr.write(e.stack+'\n');process.exitCode=1;});
