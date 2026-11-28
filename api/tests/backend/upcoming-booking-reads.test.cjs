const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
test('booking tabs partition elapsed active appointments using the server clock without completing or settling them',async t=>{
 await require('./isolated-db.cjs').isolatedDatabase();require('@nestjs/common').Logger.overrideLogger(false);
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');
 const app=await createApp();t.after(()=>app.close());await app.listen(0,'127.0.0.1');
 const db=app.get(PrismaService).client,f=await require('./booking-fixture.cjs').bookingFixture(db),user=await f.account('CUSTOMER'),other=await f.account('CUSTOMER');
 await db.user.updateMany({data:{isEmailVerified:true}});
 const origin=await app.getUrl()+'/api/v1',base=origin+'/bookings/mine',now=Date.now();
 await db.service.update({where:{id:f.service.id},data:{price:0}});
 let ordinal=0;
 async function booking(status,start,end,customerId=user.profile.id){
  const startAt=new Date(now+start*60000),endAt=new Date(now+end*60000);
  const account=customerId===user.profile.id?user:other,staff=f.staff[start===-30||account===other?1:0];
  const body=f.body('2030-01-'+String(++ordinal).padStart(2,'0')+'T09:00:00+07:00',staff.id);
  const preview=await fetch(origin+'/bookings/preview-price',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({branchId:f.branch.id,selections:body.selections})});assert.equal(preview.status,200,await preview.clone().text());const quote=await preview.json();
  const response=await fetch(origin+'/bookings',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+account.token,'idempotency-key':'read-'+randomUUID()},body:JSON.stringify({...body,bookingQuote:quote.bookingQuote,depositQuote:quote.walletDeposit.quote})});assert.equal(response.status,201,await response.clone().text());const row=await response.json();
  await db.$transaction(async tx=>{
   await tx.booking.update({where:{id:row.id},data:{startAt,endAt}});
   await tx.bookingService.updateMany({where:{bookingId:row.id},data:{startAt,endAt}});
   const steps=status==='PENDING'?[]:status==='CANCELLED'?['CANCELLED']:status==='CONFIRMED'?['CONFIRMED']:status==='CHECKED_IN'?['CONFIRMED','CHECKED_IN']:['CONFIRMED','CHECKED_IN','COMPLETED'];
   let from='PENDING';for(const to of steps){await tx.booking.update({where:{id:row.id},data:{status:to,pendingExpiresAt:null,version:{increment:1}}});await tx.bookingStatusHistory.create({data:{bookingId:row.id,fromStatus:from,toStatus:to,reason:'TEST ONLY read fixture'}});from=to;}
  });return row;
 }
 const future=await booking('CONFIRMED',60,90),ongoing=await booking('CHECKED_IN',0,30),old=await booking('CONFIRMED',-90,-60),overrun=await booking('CHECKED_IN',-60,-30),boundary=await booking('PENDING',-30,0),completed=await booking('COMPLETED',-120,-90),cancelled=await booking('CANCELLED',120,150);
 await booking('CONFIRMED',-90,-60,other.profile.id);
 const state=async()=>({bookings:await db.booking.findMany({where:{customerId:user.profile.id},orderBy:{id:'asc'}}),deposits:await db.bookingDeposit.count(),ledger:await db.walletTransfer.count(),payables:await db.businessPayable.count(),audit:await db.auditLog.count(),history:await db.bookingStatusHistory.count()});
 const before=await state();
 const detailResponse=await fetch(origin+'/bookings/'+future.id,{headers:{authorization:'Bearer '+user.token}});assert.equal(detailResponse.status,200);const detail=await detailResponse.json();
 assert.equal(detail.earlyCheckInMinutes,30);assert.equal(Date.parse(detail.checkInAvailableAt),Date.parse(detail.startAt)-30*60000);
 assert.equal(detail.noShowGraceMinutes,15);assert.equal(Date.parse(detail.noShowAvailableAt),Date.parse(detail.startAt)+15*60000);
 const noShowResponse=await fetch(origin+'/bookings/'+future.id+'/no-show',{method:'POST',headers:{authorization:'Bearer '+f.ownerToken,'content-type':'application/json'},body:JSON.stringify({expectedVersion:detail.version})});assert.equal(noShowResponse.status,409);const noShowBody=await noShowResponse.json();assert.equal(noShowBody.code,'BOOKING_NO_SHOW_TOO_EARLY');assert.match(noShowBody.message,/Chưa hết thời gian chờ/);
 const blocked=await fetch(origin+'/bookings/'+future.id+'/checkin',{method:'POST',headers:{authorization:'Bearer '+f.ownerToken,'content-type':'application/json'},body:JSON.stringify({expectedVersion:detail.version})});assert.equal(blocked.status,409);const blockedBody=await blocked.json();assert.equal(blockedBody.code,'BOOKING_CHECKIN_TOO_EARLY');assert.match(blockedBody.message,/Chưa đến thời gian/);
 const read=async query=>{const response=await fetch(base+'?'+query,{headers:{authorization:'Bearer '+user.token}});assert.equal(response.status,200,await response.clone().text());return response.json();};
 const upcoming=await read('tab=upcoming');assert.deepEqual(new Set(upcoming.items.map(r=>r.id)),new Set([future.id,ongoing.id]));assert.ok(upcoming.items.every(r=>Date.parse(r.endAt)>Date.parse(upcoming.serverNow)));
 const overdue=await read('tab=overdue');assert.deepEqual(new Set(overdue.items.map(r=>r.id)),new Set([old.id,overrun.id,boundary.id]));assert.ok(overdue.items.every(r=>Date.parse(r.endAt)<=Date.parse(overdue.serverNow)));
 const p1=await read('tab=overdue&limit=2&page=1'),p2=await read('tab=overdue&limit=2&page=2');assert.equal(p1.total,3);assert.equal(p2.total,3);assert.equal(new Set([...p1.items,...p2.items].map(r=>r.id)).size,3);
 assert.equal((await read('tab=overdue&status=CONFIRMED')).items[0].id,old.id);assert.equal((await read('tab=overdue&futureOnly=true')).total,0);
 assert.equal((await read('tab=upcoming&futureOnly=true')).items[0].id,future.id);
 assert.equal((await read('tab=completed')).items[0].id,completed.id);assert.equal((await read('tab=cancelled')).items[0].id,cancelled.id);assert.equal((await read('tab=all')).total,7);
 assert.deepEqual(await state(),before,'Reading a temporal category must never change booking status, money, history, or audit.');
});
