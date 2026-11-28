const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
test('HTTP/SQL administrative addresses round-trip, reject invalid combinations, preserve approved address gates',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 Object.assign(process.env,{R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',R2_ACCESS_KEY_ID:'TEST_ONLY',R2_SECRET_ACCESS_KEY:'TEST_ONLY',R2_BUCKET_NAME:'test-only',R2_ENDPOINT:'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'});require('@aws-sdk/client-s3').S3Client.prototype.send=async()=>{throw Error('External transport forbidden');};require('@nestjs/common').Logger.overrideLogger(false);
 const {addressKit}=await import('../../dist/locations/addresskit.js');addressKit.transport=async()=>{throw Error('TEST ONLY offline')};
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const call=(method,path,data,token)=>fetch(base+'/api/v1/'+path,{method,headers:{...(data?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const p=await call('GET','locations/addresskit/provinces');assert.equal(p.status,200);assert.equal((await p.json()).items.length,34);
  const w=await(await call('GET','locations/addresskit/provinces/79/wards')).json();const ward=w.items[0];
  const email=randomUUID()+'@example.invalid',password='TEST ONLY address integration';assert.equal((await call('POST','auth/register',{email,password,fullName:'TEST ONLY Owner',accountType:'BUSINESS_OWNER'})).status,201);
  const owner=await(await call('POST','auth/login',{email,password})).json();const a={provinceCode:'79',wardCode:ward.code,addressDetail:'12 TEST ONLY street',provinceName:'FORGED',wardName:'FORGED'};
  const created=await call('POST','business',{name:'TEST ONLY Address business',...a},owner.accessToken);assert.equal(created.status,201,await created.clone().text());const b=await created.json();assert.equal(b.provinceCode,'79');assert.equal(b.wardName,ward.name);assert.ok(b.registeredAddress.includes(ward.name));
  const saved=await db.business.findUnique({where:{id:b.id}});assert.equal(saved.addressDetail,a.addressDetail);
  assert.equal((await call('PATCH','business/'+b.id,{...a,wardCode:'00004'},owner.accessToken)).status,400);
  assert.equal((await call('PATCH','business/'+b.id,{wardName:'FORGED'},owner.accessToken)).status,400);
  await db.business.update({where:{id:b.id},data:{status:'APPROVED'}});
  assert.equal((await call('PATCH','business/'+b.id,{...a,addressDetail:'13 TEST ONLY street'},owner.accessToken)).status,409);
  const branchResponse=await call('POST','branches/business/'+b.id,{name:'TEST ONLY Address branch',address:'placeholder',contactPhone:'0901234567',registrationType:'BUSINESS_LOCATION',...a},owner.accessToken);assert.equal(branchResponse.status,201,await branchResponse.clone().text());const branch=await branchResponse.json();assert.equal(branch.ward.code,ward.code);assert.equal(branch.ward.province.code,'HCM');assert.equal(branch.wardName,ward.name);
  const updated=await call('PATCH','branches/'+branch.id,{...a,addressDetail:'14 TEST ONLY street'},owner.accessToken);assert.equal(updated.status,200,await updated.clone().text());assert.equal((await updated.json()).addressDetail,'14 TEST ONLY street');
  const reread=await call('GET','branches/'+branch.id+'/manage',null,owner.accessToken);assert.equal(reread.status,200);assert.equal((await reread.json()).wardCode,ward.code);
  await db.branch.update({where:{id:branch.id},data:{status:'APPROVED'}});
  assert.equal((await call('PATCH','branches/'+branch.id,{...a,addressDetail:'15 TEST ONLY street'},owner.accessToken)).status,409);
  assert.equal((await db.branch.findUnique({where:{id:branch.id}})).addressDetail,'14 TEST ONLY street');
  const media=await db.mediaFile.create({data:{purpose:'LEGAL_DOCUMENT',visibility:'PRIVATE',businessId:b.id,branchId:branch.id,uploaderId:owner.user.id,storageKey:'test-only/'+randomUUID(),mimeType:'application/pdf',sizeBytes:10,sha256:'c'.repeat(64)}});
  const change={...a,addressDetail:'16 TEST ONLY street',address:'placeholder',registrationType:'BUSINESS_LOCATION',mediaId:media.id};
  const requests=await Promise.all([call('POST','branches/'+branch.id+'/change-requests',change,owner.accessToken),call('POST','branches/'+branch.id+'/change-requests',change,owner.accessToken)]);assert.deepEqual(requests.map(r=>r.status).sort(),[201,409]);const pending=await requests.find(r=>r.status===201).json();assert.equal(pending.proposedSnapshot.wardCode,ward.code);
  assert.equal((await db.branch.findUnique({where:{id:branch.id}})).addressDetail,'14 TEST ONLY street');
  const fixture=await require('./booking-fixture.cjs').bookingFixture(db,0),admin=await fixture.account('PLATFORM_ADMIN');
  const decision={expectedVersion:pending.version,decision:'APPROVE'};const reviews=await Promise.all([call('POST','admin/branch-change-requests/'+pending.id+'/review',decision,admin.token),call('POST','admin/branch-change-requests/'+pending.id+'/review',decision,admin.token)]);assert.deepEqual(reviews.map(r=>r.status).sort(),[200,409]);
  const applied=await db.branch.findUnique({where:{id:branch.id}});assert.equal(applied.addressDetail,'16 TEST ONLY street');assert.equal(applied.wardCode,ward.code);assert.equal(applied.wardName,ward.name);
 }finally{await app.close();}
});
