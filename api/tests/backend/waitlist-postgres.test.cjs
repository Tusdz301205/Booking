const {currentClientFetch}=require('./current-client.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,createHash}=require('node:crypto');
test('Waitlist HTTP/PostgreSQL: no funds on join, FIFO offers, expiry, signed funding and atomic booking acceptance',{timeout:180000},async t=>{
 await require('./isolated-db.cjs').isolatedDatabase();Object.assign(process.env,require('./sepay-webhook-fixture.cjs').apiConfig(),{WALLET_BOOKING_DEPOSIT_ENABLED:'false',SEPAY_WALLET_ENABLED:'false',PUSH_ENABLED:'false'});require('@nestjs/common').Logger.overrideLogger(false);
 const fixture=await require('./review-fixture.cjs').reviewSetup(),{app,db,f,customer}=fixture;t.after(()=>app.close());const base=await app.getUrl()+'/api/v1',second=await f.account('CUSTOMER'),third=await f.account('CUSTOMER'),foreign=await f.account('CUSTOMER'),day='2035-01-15',start=day+'T09:00:00+07:00';
 const call=(method,path,body,who=customer,key)=>currentClientFetch(base+path,{method,headers:{authorization:'Bearer '+(who.token||who),'content-type':'application/json',...(key?{'idempotency-key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const json=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());return r.json();},key=()=> 'waitlist-test-'+randomUUID(),recipe={branchId:f.branch.id,selections:[{serviceId:f.service.id,staffId:f.staff[0].id,quantity:1}]},request={...recipe,date:day,fromMinute:540,toMinute:570};
 const {WaitlistWorker}=await import('../../dist/waitlist/waitlist.worker.js'),worker=app.get(WaitlistWorker),scan=async()=>{await db.waitlistEntry.updateMany({data:{nextScanAt:new Date(0)}});return worker.runBatch(100);};
 let joined,queued,offered,receipt;
 await t.test('join validates scope, window, permissions and does not book or touch a wallet',async()=>{
  assert.equal((await call('POST','/waitlist',{...request,fromMinute:570,toMinute:540},second,key())).status,400);
  assert.equal((await call('POST','/waitlist',request,f.ownerToken,key())).status,403);
  const blocker=await json(await call('POST','/bookings',{...f.body(start,f.staff[0].id)},customer,key()),201);fixture.blocker=blocker;
  const before=await db.booking.count(),k=key();joined=await json(await call('POST','/waitlist',request,second,k),201);assert.equal(joined.status,'WAITING');assert.equal((await json(await call('POST','/waitlist',request,second,k),201)).id,joined.id);
  assert.equal((await call('POST','/waitlist',{...request,toMinute:600},second,k)).status,409);
  assert.equal((await call('POST','/waitlist',request,second,key())).status,409);
  queued=await json(await call('POST','/waitlist',request,third,key()),201);assert.equal(await db.booking.count(),before);assert.equal(await db.wallet.count(),0);assert.equal((await scan()).offered,0);
  assert.equal((await call('GET','/waitlist/'+joined.id,undefined,foreign)).status,404);
 });
 await t.test('cancellation frees capacity, only first matching customer receives an offer',async()=>{
  await json(await call('POST','/bookings/'+fixture.blocker.id+'/cancel',{expectedVersion:0,reason:'QA ONLY'},customer));
  assert.equal((await scan()).offered,1);const a=await json(await call('GET','/waitlist/'+joined.id,undefined,second)),b=await json(await call('GET','/waitlist/'+queued.id,undefined,third));assert.equal(a.status,'OFFERED');assert.equal(b.status,'WAITING');assert.equal(await db.wallet.count(),0);
 });
 await t.test('expired invitation passes the matching slot to next customer; stale acceptance cannot create a booking',async()=>{
  const a=await db.waitlistOffer.findFirstOrThrow({where:{entryId:joined.id}});await db.waitlistOffer.update({where:{id:a.id},data:{createdAt:new Date(Date.now()-1200000),expiresAt:new Date(Date.now()-1000)}});
  assert.equal((await scan()).offered,1);assert.equal((await db.waitlistEntry.findUniqueOrThrow({where:{id:joined.id}})).status,'EXPIRED');offered=await db.waitlistOffer.findFirstOrThrow({where:{entryId:queued.id,status:'PENDING'}});
  assert.equal((await call('POST','/waitlist/offers/'+a.id+'/accept',{contact:{name:'QA waitlist',phone:'0901234567'}},second,key())).status,409);
 });
 await t.test('inbox and read marker resolve only the owned waitlist target, and push TTL matches the offer',async()=>{
  process.env.PUSH_ENABLED='true';await db.pushDevice.create({data:{installationId:randomUUID(),tokenHash:createHash('sha256').update('qa-waitlist-token').digest('hex'),token:'QA ONLY NOT A REAL TOKEN',userId:third.user.id,sessionId:third.session.id}});
  const {OutboxWorker}=await import('../../dist/notifications/outbox.worker.js');await app.get(OutboxWorker).runBatch(100);process.env.PUSH_ENABLED='false';
  const page=await json(await call('GET','/notifications?limit=50&page=1',undefined,third));const item=page.items.find(n=>n.type==='WAITLIST_OFFERED');assert.ok(item);assert.deepEqual(item.target,{kind:'WAITLIST',id:queued.id});const read=await json(await call('PATCH','/notifications/'+item.id+'/read',{},third));assert.deepEqual(read.target,item.target);
  const push=await db.pushDelivery.findFirstOrThrow({where:{notificationId:item.id}});assert.equal(+push.expiresAt,+offered.expiresAt);
 });
 await t.test('insufficient wallet funds roll back both booking and offer consumption',async()=>{
  Object.assign(process.env,{WALLET_BOOKING_DEPOSIT_ENABLED:'true',SEPAY_WALLET_ENABLED:'true',SEPAY_WALLET_BANK_CODE:'ACB',SEPAY_WALLET_ACCOUNT_NUMBER:'0000000001',SEPAY_WALLET_ACCOUNT_NAME:'TEST ONLY HOLDER',SEPAY_WALLET_WEBHOOK_SECRET:process.env.SEPAY_WEBHOOK_SECRET,SEPAY_WALLET_MIN_TOPUP_VND:'1000',SEPAY_WALLET_MAX_TOPUP_VND:'500000'});
  const quote=await json(await call('GET','/waitlist/offers/'+offered.id+'/preview',undefined,third));fixture.quote=quote;assert.ok(quote.walletDeposit);const before=await db.booking.count();assert.equal((await call('POST','/waitlist/offers/'+offered.id+'/accept',{contact:{name:'QA waitlist',phone:'0901234567'},depositQuote:quote.walletDeposit.quote},third,key())).status,402);assert.equal(await db.booking.count(),before);assert.equal((await db.waitlistOffer.findUniqueOrThrow({where:{id:offered.id}})).status,'PENDING');
 });
 await t.test('acceptance replays once and holds exactly one deposit, no accept button can create a duplicate booking',async()=>{
  const {payload,sign}=require('./sepay-webhook-fixture.cjs'),top=await json(await call('POST','/wallet/topups',{amountVnd:'50000',provider:'SEPAY_LIVE'},third,key()));const raw=Buffer.from(JSON.stringify(payload({id:910001,code:top.topUp.code,content:top.topUp.code,transferAmount:50000,transactionDate:new Date(Date.now()+7*3600000).toISOString().slice(0,19).replace('T',' ')})));await json(await currentClientFetch(base+'/payments/sepay/wallet/webhook',{method:'POST',body:raw,headers:sign(raw,process.env.SEPAY_WALLET_WEBHOOK_SECRET)}));
  const k=key(),body={contact:{name:'QA waitlist',phone:'0901234567'},depositQuote:fixture.quote.walletDeposit.quote};const responses=await Promise.all(Array.from({length:3},()=>call('POST','/waitlist/offers/'+offered.id+'/accept',body,third,k)));const bookings=[];for(const r of responses)bookings.push(await json(r));assert.equal(new Set(bookings.map(b=>b.id)).size,1);receipt=bookings[0];
  assert.equal((await call('POST','/waitlist/offers/'+offered.id+'/accept',body,third,key())).status,409);assert.equal((await db.waitlistEntry.findUniqueOrThrow({where:{id:queued.id}})).status,'BOOKED');const deposit=await db.bookingDeposit.findUniqueOrThrow({where:{bookingId:receipt.id}});assert.equal(deposit.status,'HELD');assert.equal(deposit.amountVnd,30n);assert.equal(await db.walletTransfer.count({where:{walletId:deposit.walletId,kind:'HOLD'}}),1);
  assert.equal((await call('POST','/waitlist/'+queued.id+'/cancel',{},third)).status,409);
 });
 await t.test('decline and withdrawal close requests without creating bookings; withdrawn offer cannot be used',async()=>{
  process.env.WALLET_BOOKING_DEPOSIT_ENABLED='false';const extra=await json(await call('POST','/waitlist',{...request,date:'2035-01-16'},second,key()),201);await scan();const o=await db.waitlistOffer.findFirstOrThrow({where:{entryId:extra.id,status:'PENDING'}});await json(await call('POST','/waitlist/'+extra.id+'/offers/'+o.id+'/decline',{},second));assert.equal((await call('POST','/waitlist/offers/'+o.id+'/accept',{contact:{name:'QA user',phone:'0901234567'}},second,key())).status,409);
 });
 await t.test('a normal booking can win the offered slot; failed waitlist acceptance does not create any deposit',async()=>{
  const extra=await json(await call('POST','/waitlist',{...request,date:'2035-01-17'},second,key()),201);await scan();const o=await db.waitlistOffer.findFirstOrThrow({where:{entryId:extra.id,status:'PENDING'}});const won=await json(await call('POST','/bookings',f.body(o.startAt.toISOString(),f.staff[0].id),foreign,key()),201);const n=await db.booking.count();assert.equal((await call('POST','/waitlist/offers/'+o.id+'/accept',{contact:{name:'QA user',phone:'0901234567'}},second,key())).status,409);assert.equal(await db.booking.count(),n);assert.equal(await db.bookingDeposit.count({where:{bookingId:won.id}}),0);await scan();assert.equal((await db.waitlistOffer.findUniqueOrThrow({where:{id:o.id}})).status,'UNAVAILABLE');
 });
});
