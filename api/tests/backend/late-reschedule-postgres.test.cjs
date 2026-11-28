const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {currentClientFetch}=require('./current-client.cjs'),{apiConfig,environment,sign,payload}=require('./sepay-webhook-fixture.cjs');
test('Late rescheduling requires owner exception, preserves held funds and rechecks competing slots',{skip:!process.env.TEST_DATABASE_URL,timeout:120000},async t=>{
 await require('./isolated-db.cjs').isolatedDatabase();require('@nestjs/common').Logger.overrideLogger(false);
 t.after(environment({...apiConfig(),SEPAY_TEST_WALLET_ENABLED:'true',SEPAY_TEST_WALLET_BANK_CODE:'ACB',SEPAY_TEST_WALLET_ACCOUNT_NUMBER:'0000000001',SEPAY_TEST_WALLET_ACCOUNT_NAME:'TEST RECEIVER',SEPAY_TEST_WALLET_WEBHOOK_SECRET:'T'.repeat(64)}));
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();t.after(()=>app.close());await app.listen(0,'127.0.0.1');
 const db=app.get(PrismaService).client,base=await app.getUrl()+'/api/v1',f=await require('./booking-fixture.cjs').bookingFixture(db),customer=await f.account('CUSTOMER'),other=await f.account('CUSTOMER'),receptionist=await f.account('RECEPTIONIST',{businessId:f.business.id,branchId:f.branch.id});
 await db.user.updateMany({data:{isEmailVerified:true}});await db.service.update({where:{id:f.service.id},data:{price:450000}});await db.branchBookingPolicy.update({where:{branchId:f.branch.id},data:{confirmationMode:'AUTO',rescheduleHours:4}});
 const key=()=> 'late-'+randomUUID(),call=(method,path,token,body,k)=>currentClientFetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{}),...(k?{'idempotency-key':k}:{})},...(body?{body:JSON.stringify(body)}:{})}),json=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());return r.json();},read=async(...args)=>json(await call(...args));
 let bank=91000;async function fund(user){const top=await read('POST','/wallet/topups',user.token,{provider:'SEPAY_TEST',amountVnd:'500000'},key()),raw=Buffer.from(JSON.stringify(payload({id:++bank,code:top.topUp.code,content:top.topUp.code,transferAmount:500000,transactionDate:new Date(Date.now()+7*3600000).toISOString().slice(0,19).replace('T',' ')})));await json(await fetch(base+'/payments/sepay/wallet/test/webhook',{method:'POST',body:raw,headers:sign(raw,'T'.repeat(64))}));}
 async function book(user,day){const body=f.body('2035-05-'+day+'T02:00:00Z',f.staff[0].id),q=await read('POST','/bookings/preview-price',null,{branchId:f.branch.id,selections:body.selections});return json(await call('POST','/bookings',user.token,{...body,depositQuote:q.walletDeposit.quote},key()),201);}
 async function moveStart(id,hours){const startAt=new Date(Date.now()+hours*3600000),endAt=new Date(+startAt+1800000);await db.$transaction(async tx=>{await tx.booking.update({where:{id},data:{startAt,endAt}});await tx.bookingService.updateMany({where:{bookingId:id},data:{startAt,endAt}});});}
 async function request(id,target){const b=await db.booking.findUniqueOrThrow({where:{id}});return json(await call('POST','/bookings/'+id+'/change-requests',customer.token,{requestType:'RESCHEDULE',expectedBookingVersion:b.version,proposedStartAt:target,reason:'TEST need exception',allowLateReschedule:true},key()),201);}
 async function approve(id,token=f.ownerToken,extra={approveLateReschedule:true,reviewNote:'TEST owner accepts exception'}){const r=await db.appointmentChangeRequest.findUniqueOrThrow({where:{id}}),b=await db.booking.findUniqueOrThrow({where:{id:r.bookingId}});return call('PATCH','/bookings/change-requests/'+id+'/approve',token,{expectedVersion:r.version,expectedBookingVersion:b.version,...extra});}
 const state=async id=>({deposit:await db.bookingDeposit.findUniqueOrThrow({where:{bookingId:id}}),wallet:await db.wallet.findUniqueOrThrow({where:{customerId_scope:{customerId:customer.profile.id,scope:'DEMO'}}}),entries:await db.walletTransfer.count(),payables:await db.businessPayable.count()});
 await fund(customer);await fund(other);
 const b=await book(customer,'01');await moveStart(b.id,1);
 const original=await db.booking.findUniqueOrThrow({where:{id:b.id}}),before=await state(b.id),items=await db.bookingService.findMany({where:{bookingId:b.id}});
 const slots=await read('GET','/bookings/'+b.id+'/reschedule-slots?date=2035-05-02&expectedBookingVersion='+original.version,customer.token);assert.equal(slots.lateReschedule,true);assert.ok(slots.slots.length);
 const r=await request(b.id,'2035-05-02T02:00:00Z');assert.equal((await db.appointmentChangeRequest.findUniqueOrThrow({where:{id:r.id}})).lateReschedule,true);
 await t.test('Only an explicit owner exception with a reason can approve; failed reviews retain old time and all funds',async()=>{
  assert.equal((await approve(r.id,receptionist.token)).status,403);
  assert.equal((await approve(r.id,f.ownerToken,{})).status,400);
  assert.equal((await approve(r.id,f.ownerToken,{approveLateReschedule:true})).status,400);
  assert.equal((await db.booking.findUniqueOrThrow({where:{id:b.id}})).startAt.toISOString(),original.startAt.toISOString());assert.deepEqual(await state(b.id),before);
 });
 await t.test('Slot occupied after submission cannot be approved; retries retain the same deposit',async()=>{
  const blocker=await book(other,'02');assert.equal((await approve(r.id)).status,409);assert.deepEqual(await state(b.id),{...before,entries:before.entries+1});
  const row=await db.booking.findUniqueOrThrow({where:{id:blocker.id}});await read('POST','/bookings/'+blocker.id+'/cancel',f.ownerToken,{expectedVersion:row.version,reason:'TEST unblock'});
  const stable=await state(b.id);await json(await approve(r.id));const after=await state(b.id);assert.deepEqual(after,stable);
  const changed=await db.booking.findUniqueOrThrow({where:{id:b.id}});assert.equal(changed.startAt.toISOString(),'2035-05-02T02:00:00.000Z');assert.equal(after.deposit.status,'HELD');
  assert.deepEqual((await db.bookingService.findMany({where:{bookingId:b.id}})).map(i=>i.id),items.map(i=>i.id));
  const saved=await db.appointmentChangeRequest.findUniqueOrThrow({where:{id:r.id}});assert.equal(saved.reviewedById,f.ownerUser.id);assert.equal(saved.reviewNote,'TEST owner accepts exception');
  assert.equal((await approve(r.id)).status,409);
 });
 await t.test('An on-time request remains approvable when policy cutoff changes after submission',async()=>{
  const ontime=await request(b.id,'2035-05-03T02:00:00Z'),snapshot=await db.appointmentChangeRequest.findUniqueOrThrow({where:{id:ontime.id}});assert.equal(snapshot.lateReschedule,false);
  await db.branchBookingPolicy.update({where:{branchId:f.branch.id},data:{rescheduleHours:200000}});
  await json(await approve(ontime.id,receptionist.token,{}));assert.equal((await state(b.id)).deposit.status,'HELD');
  await db.branchBookingPolicy.update({where:{branchId:f.branch.id},data:{rescheduleHours:4}});
 });
 await t.test('Expired requests, cancelled bookings and resolved deposits cannot be moved as exceptions',async()=>{
  await moveStart(b.id,1);const expired=await request(b.id,'2035-05-04T02:00:00Z');await db.appointmentChangeRequest.update({where:{id:expired.id},data:{expiresAt:new Date(Date.now()-1)}});assert.equal((await approve(expired.id)).status,409);
  const v=await db.booking.findUniqueOrThrow({where:{id:b.id}});await read('POST','/bookings/'+b.id+'/cancel',f.ownerToken,{expectedVersion:v.version,reason:'TEST owner cancels'});
  const after=await state(b.id);assert.equal(after.deposit.status,'REFUNDED');assert.equal((await approve(expired.id)).status,409);assert.deepEqual(await state(b.id),after);
 });
});
