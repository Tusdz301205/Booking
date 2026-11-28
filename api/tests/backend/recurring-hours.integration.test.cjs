const {currentClientFetch}=require('./current-client.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const {bookingFixture}=require('./booking-fixture.cjs');

test('recurring calendar clamps month end, restores the anchor and uses Vietnam time',async()=>{
 const {expandRecurrence}=await import('../../dist/recurring/recurrence-schedule.js');
 assert.deepEqual(expandRecurrence('2028-01-31','09:00','MONTHLY',4).starts.map(d=>d.toISOString()),['2028-01-31T02:00:00.000Z','2028-02-29T02:00:00.000Z','2028-03-31T02:00:00.000Z','2028-04-30T02:00:00.000Z']);
 assert.deepEqual(expandRecurrence('2027-12-25','00:00','BIWEEKLY',3).starts.map(d=>d.toISOString()),['2027-12-24T17:00:00.000Z','2028-01-07T17:00:00.000Z','2028-01-21T17:00:00.000Z']);
 for(const args of [['2028-02-30','09:00','WEEKLY',2],['2028-01-01','24:00','WEEKLY',2],['2028-01-01','09:00','WEEKLY',13],['2028-01-31','09:00','MONTHLY',3,'2028-03-30']])assert.throws(()=>expandRecurrence(...args),e=>e.getStatus()===400);
});

test('HTTP weekly hours and holidays govern recurring plans, atomic creation, replay and cancellation',{skip:!process.env.DATABASE_URL,timeout:90000},async()=>{
 Object.assign(process.env,{NODE_ENV:'test',JWT_ACCESS_SECRET:randomBytes(48).toString('hex'),JWT_REFRESH_SECRET:randomBytes(48).toString('hex')});
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');
 const app=await createApp();app.useLogger(false);const db=app.get(PrismaService).client;let f,customer,other;
 try{
  await app.listen(0,'127.0.0.1');const base=(await app.getUrl())+'/api/v1';
  f=await bookingFixture(db);customer=await f.account('CUSTOMER');other=await f.account('CUSTOMER');
  const call=(path,method='GET',body,token=customer.token,key)=>{if(path==='/recurring/preview'&&body){const {contact,...previewBody}=body;body=previewBody;}return currentClientFetch(base+path,{method,headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});};
  const input={branchId:f.branch.id,selections:[{serviceId:f.service.id,quantity:1}],staffMode:'SAME_STAFF',staffId:f.staff[0].id,frequency:'WEEKLY',startDate:'2050-01-03',preferredTime:'09:00',occurrenceCount:2,contact:{name:'TEST ONLY recurring hours',phone:'0000000000'}};
  const hours=Array.from({length:7},(_,dayOfWeek)=>({dayOfWeek,isOff:false,openTime:'09:00',closeTime:'17:00'}));
  let r=await call('/recurring/preview','POST',input);assert.equal(r.status,200,await r.clone().text());let preview=await r.json();assert.equal(preview.canCreate,true);assert.equal(preview.reservation,false);assert.equal(preview.bookingLimits.maxPendingBookings,3);
  preview=await (await call('/recurring/preview','POST',{...input,occurrenceCount:4})).json();assert.ok(preview.blockingReasons.includes('PENDING_BOOKING_LIMIT'));assert.equal(preview.canCreate,false);
  assert.equal((await call(`/branches/${f.branch.id}/booking-policy`,'PUT',{bookingHorizonDays:90},f.ownerToken)).status,200);
  preview=await (await call('/recurring/preview','POST',input)).json();assert.ok(preview.occurrences.every(row=>row.reasonCode==='TIME_POLICY'));assert.equal(preview.bookingLimits.bookingHorizonDays,90);
  assert.equal((await call(`/branches/${f.branch.id}/booking-policy`,'PUT',{bookingHorizonDays:36500,confirmationMode:'AUTO',maxPendingBookings:1},f.ownerToken)).status,200);
  preview=await (await call('/recurring/preview','POST',input)).json();assert.equal(preview.canCreate,true);assert.equal(preview.bookingLimits.confirmationMode,'AUTO');
  assert.equal((await call(`/branches/${f.branch.id}/booking-policy`,'PUT',{confirmationMode:'MANUAL',maxPendingBookings:3},f.ownerToken)).status,200);
  // Recurring cannot bypass owner-selected weekly closures.
  const weekday=new Date(input.startDate+'T00:00:00Z').getUTCDay();
  const closed=hours.map(day=>day.dayOfWeek===weekday?{dayOfWeek:weekday,isOff:true}:day);
  assert.equal((await call(`/branches/${f.branch.id}/working-hours`,'PUT',{days:closed},f.ownerToken)).status,200);
  preview=await (await call('/recurring/preview','POST',input)).json();assert.equal(preview.canCreate,false);assert.ok(preview.occurrences.every(row=>row.reasonCode==='BRANCH_WINDOW'));
  const key='recurring-hours-'+randomUUID();assert.equal((await call('/recurring','POST',input,customer.token,key)).status,409);assert.equal(await db.recurringBookingPlan.count({where:{branchId:f.branch.id}}),0);assert.equal(await db.booking.count({where:{branchId:f.branch.id}}),0);
  // Special dates override the weekly calendar; later conflicts still roll back everything.
  assert.equal((await call(`/branches/${f.branch.id}/working-hours`,'PUT',{days:hours},f.ownerToken)).status,200);
  assert.equal((await call(`/branches/${f.branch.id}/holidays/2050-01-10`,'PUT',{mode:'CLOSED',reason:'TEST ONLY closure'},f.ownerToken)).status,200);
  preview=await (await call('/recurring/preview','POST',input)).json();assert.equal(preview.occurrences[0].available,true);assert.equal(preview.occurrences[1].reasonCode,'BRANCH_WINDOW');
  assert.equal((await call('/recurring','POST',input,customer.token,key)).status,409);assert.equal(await db.booking.count({where:{branchId:f.branch.id}}),0);
  assert.equal((await call(`/branches/${f.branch.id}/holidays/2050-01-10`,'DELETE',undefined,f.ownerToken)).status,200);
  // One command replay produces exactly one complete plan, even with two requests.
  const responses=await Promise.all([call('/recurring','POST',input,customer.token,key),call('/recurring','POST',input,customer.token,key)]);
  for(const response of responses)assert.equal(response.status,201,await response.clone().text());
  const receipt=await responses[0].json();assert.deepEqual(await responses[1].json(),receipt);assert.equal(receipt.occurrences.length,2);
  assert.equal(await db.recurringBookingPlan.count({where:{branchId:f.branch.id}}),1);assert.equal(await db.booking.count({where:{branchId:f.branch.id}}),2);
  const read=await call('/recurring/'+receipt.id);assert.equal(read.status,200);let plan=await read.json();
  assert.deepEqual(plan.occurrences.map(row=>row.ordinal),[0,1]);
  assert.equal((await call('/recurring/'+receipt.id,'GET',undefined,other.token)).status,404);
  const first=plan.occurrences[0],cancelPath=`/recurring/${plan.id}/occurrences/${first.bookingId}`;
  assert.equal((await call(cancelPath,'DELETE',{expectedVersion:first.version,reason:'TEST ONLY cancel one'})).status,200);
  plan=await (await call('/recurring/'+plan.id)).json();assert.equal(plan.occurrences[0].status,'CANCELLED');assert.equal(plan.occurrences[1].status,'PENDING');
  assert.equal((await call(cancelPath,'DELETE',{expectedVersion:first.version,reason:'TEST ONLY stale version'})).status,409);
  // Saving more restrictive hours warns, preserving already-created bookings.
  const warning=await (await call(`/branches/${f.branch.id}/working-hours`,'PUT',{days:closed},f.ownerToken)).json();assert.equal(warning.existingBookingsPreserved,true);assert.equal(warning.conflictCount,1);
  assert.equal((await db.booking.findUnique({where:{id:plan.occurrences[1].bookingId}})).status,'PENDING');
  // Archive is intentionally separate from cancellation.
  const archived=await call('/recurring/'+plan.id,'DELETE',{expectedStatus:'ACTIVE'});assert.equal(archived.status,200);assert.equal((await archived.json()).generatedBookingsUnchanged,true);
  assert.equal((await db.booking.findUnique({where:{id:plan.occurrences[1].bookingId}})).status,'PENDING');
 }finally{
  try{if(f){
   // Retire only fixtures created by this test; append-only booking/audit history stays intact.
   const {BookingCancellationService}=await import('../../dist/bookings/booking-cancellation.service.js');
   const cancellation=app.get(BookingCancellationService),actor={userId:f.ownerUser.id,sessionId:f.ownerSession.id};
   for(const booking of await db.booking.findMany({where:{branchId:f.branch.id,status:{in:['PENDING','CONFIRMED','CHECKED_IN']}}}))await cancellation.cancel(actor,booking.id,booking.version,'TEST ONLY cleanup recurring hours');
   const ids=[f.ownerUser.id,customer?.user.id,other?.user.id].filter(Boolean);
   await db.userSession.updateMany({where:{userId:{in:ids}},data:{revokedAt:new Date()}});
   await db.user.updateMany({where:{id:{in:ids}},data:{isActive:false,deletedAt:new Date()}});
   await db.branch.update({where:{id:f.branch.id},data:{deletedAt:new Date()}});
   await db.business.update({where:{id:f.business.id},data:{deletedAt:new Date()}});
  }}finally{await app.close();}
 }
});
