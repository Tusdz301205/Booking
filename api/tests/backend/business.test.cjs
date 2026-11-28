const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
test('HTTP Business CRUD grants exact tenant and preserves booking history on deletion',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js'),{resolveTenant,allowed}=await import('../../dist/common/tenant-scope.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),service=app.get(PrismaService),db=service.client;
  const call=(method,path,data,token)=>fetch(base+'/api/v1/'+path,{method,headers:{...(data?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const owner=async()=>{const email=randomUUID()+'@example.invalid',password='TEST ONLY Business password';const signup=await call('POST','auth/register',{email,password,fullName:'TEST ONLY Owner',accountType:'BUSINESS_OWNER'});assert.equal(signup.status,201);const account=await signup.json();const login=await call('POST','auth/login',{email,password,workspace:'SALON'});assert.equal(login.status,200);return {...account,...await login.json()};};
  const a=await owner(),b=await owner();assert.equal((await call('POST','business',{name:'TEST ONLY salon'})).status,401);
  assert.equal((await call('POST','business',{},a.accessToken)).status,400);
  assert.equal((await call('POST','business',{name:'TEST ONLY salon',status:'APPROVED'},a.accessToken)).status,400);
  const slug='test-only-'+randomUUID();const race=await Promise.all([call('POST','business',{name:'TEST ONLY salon',slug},a.accessToken),call('POST','business',{name:'TEST ONLY salon',slug},a.accessToken)]);assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);const created=await race.find(r=>r.status===201).json();assert.equal(created.status,'DRAFT');assert.equal(created.ownerId,a.ownerId);
  const grants=await db.userRole.findMany({where:{userId:a.user.id},include:{role:true}});assert.equal(grants.length,1);assert.equal(grants[0].businessId,created.id);assert.equal(grants[0].branchId,null);assert.equal(grants[0].role.code,'BUSINESS_OWNER');
  assert.equal((await call('GET','business/'+created.id,null,b.accessToken)).status,403);assert.equal((await call('PATCH','business/'+created.id,{name:'steal'},b.accessToken)).status,403);
  assert.equal((await call('PATCH','business/'+created.id,{ownerId:b.ownerId},a.accessToken)).status,400);assert.equal((await call('PATCH','business/'+created.id,{name:null},a.accessToken)).status,400);
  assert.equal((await call('PATCH','business/'+created.id,{name:'TEST ONLY renamed'},a.accessToken)).status,200);
  const list=await call('GET','business/mine?page=1&limit=1',null,a.accessToken);assert.equal(list.status,200);const items=await list.json();assert.equal(items.total,1);assert.equal(items.items[0].id,created.id);assert.equal((await call('GET','business/mine?limit=101',null,a.accessToken)).status,400);
  const empty=await call('GET','business/mine',null,b.accessToken);assert.equal((await empty.json()).total,0);
  const branch=await db.branch.create({data:{businessId:created.id,name:'TEST ONLY branch',address:'SYNTHETIC'}}),category=await db.serviceCategory.create({data:{businessId:created.id,name:'TEST ONLY category',slug:randomUUID()}}),offering=await db.service.create({data:{branchId:branch.id,categoryId:category.id,name:'TEST ONLY service',price:'100',durationMinutes:30}}),staff=await db.staffProfile.create({data:{branchId:branch.id,name:'TEST ONLY staff',isBookable:true}});
  await db.staffService.create({data:{staffId:staff.id,serviceId:offering.id}});const user=await db.user.create({data:{email:randomUUID()+'@example.invalid',passwordHash:'TEST-ONLY-NOT-A-LOGIN',fullName:'TEST ONLY customer'}}),customer=await db.customerProfile.create({data:{userId:user.id}});
  const booking=await db.$transaction(async tx=>{
   const booking=await tx.booking.create({data:{bookingCode:'test-only-'+randomUUID(),branchId:branch.id,customerId:customer.id,startAt:new Date('2050-02-01T02:00:00Z'),endAt:new Date('2050-02-01T02:30:00Z'),pendingExpiresAt:new Date(Date.now()+3600000),totalOriginalAmount:100,totalDiscountAmount:0,totalEstimatedAmount:100}});
   await tx.bookingService.create({data:{bookingId:booking.id,serviceId:offering.id,staffId:staff.id,categorySnapshotId:category.id,selectionOrder:0,unitOrdinal:0,startAt:booking.startAt,endAt:booking.endAt,serviceNameSnapshot:'TEST ONLY',categoryNameSnapshot:'TEST ONLY',durationSnapshot:30,priceOriginalSnapshot:100,discountSnapshot:0,priceFinalSnapshot:100}});
   await tx.bookingContact.create({data:{bookingId:booking.id,name:'TEST ONLY',phone:'0000000000'}});await tx.bookingStatusHistory.create({data:{bookingId:booking.id,toStatus:'PENDING'}});return booking;
  });
  assert.equal((await call('DELETE','business/'+created.id,null,a.accessToken)).status,409);await db.booking.update({where:{id:booking.id},data:{status:'CANCELLED'}});assert.equal((await call('DELETE','business/'+created.id,null,a.accessToken)).status,200);
  assert.ok((await db.business.findUniqueOrThrow({where:{id:created.id}})).deletedAt);assert.equal(await db.booking.count({where:{id:booking.id}}),1);
  const scope=await resolveTenant(service,{kind:'BOOKING',param:'id'},booking.id);assert.ok(scope);assert.equal(allowed({userId:user.id,sessionId:randomUUID(),customerId:customer.id,ownerId:null,grants:[{role:'CUSTOMER',businessId:null,branchId:null}]},'customer.booking',scope),true);
 }finally{await app.close();}
});

