const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {currentClientFetch}=require('./current-client.cjs'),{apiConfig,environment,sign,payload}=require('./sepay-webhook-fixture.cjs');
test('Simulated funds: top-up, hold/refund, complete, register bank, admin-approved mock withdrawal',{skip:!process.env.TEST_DATABASE_URL,timeout:120000},async t=>{
 await require('./isolated-db.cjs').isolatedDatabase();require('@nestjs/common').Logger.overrideLogger(false);
 const restore=environment({...apiConfig(),SEPAY_TEST_WALLET_ENABLED:'true',SEPAY_TEST_WALLET_BANK_CODE:'ACB',SEPAY_TEST_WALLET_ACCOUNT_NUMBER:'0000000001',SEPAY_TEST_WALLET_ACCOUNT_NAME:'TEST RECEIVER',SEPAY_TEST_WALLET_WEBHOOK_SECRET:'T'.repeat(64),GLOWME_PAYMENT_MODE:'SIMULATION',DIRECT_DEPOSIT_ENABLED:'true',WALLET_BOOKING_DEPOSIT_ENABLED:'false'});t.after(restore);
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();t.after(()=>app.close());await app.listen(0,'127.0.0.1');
 const db=app.get(PrismaService).client,base=await app.getUrl()+'/api/v1',f=await require('./booking-fixture.cjs').bookingFixture(db),customer=await f.account('CUSTOMER'),admin=await f.account('PLATFORM_ADMIN'),foreign=await f.account('CUSTOMER');
 await db.user.updateMany({data:{isEmailVerified:true}});await db.service.update({where:{id:f.service.id},data:{price:450000}});await db.branchBookingPolicy.update({where:{branchId:f.branch.id},data:{confirmationMode:'AUTO'}});
 const key=()=> 'simulation-'+randomUUID(),call=(method,path,token,body,k)=>currentClientFetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{}),...(k?{'idempotency-key':k}:{})},...(body?{body:JSON.stringify(body)}:{})}),json=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());return r.json();},wallet=()=>jsonCall('GET','/wallet',customer.token),jsonCall=async(...args)=>json(await call(...args));
 let receipt,deposit,account,withdrawal;
 await t.test('Removed real-money webhooks and per-salon SePay setup are unreachable',async()=>{
  for(const route of ['/payments/sepay/webhook','/payments/sepay/wallet/webhook','/payments/sepay/wallet-live-lab/webhook','/payments/sepay/connections/'+randomUUID()+'/webhook'])assert.equal((await call('POST',route,customer.token,{})).status,404,route);
  assert.equal((await call('POST','/payments/businesses/'+f.business.id+'/connections',f.ownerToken,{environment:'live'})).status,404);
 });
 await t.test('SePay Test Mode: pending until signed receipt, wrong amounts isolated, replay credits once, no instant funding',async()=>{
  const k=key(),body={provider:'SEPAY_TEST',amountVnd:'500000'};const first=await jsonCall('POST','/wallet/topups',customer.token,body,k);const again=await jsonCall('POST','/wallet/topups',customer.token,body,k);assert.equal(first.topUp.id,again.topUp.id);
  assert.match(first.topUp.code,/^GLOW[0-9]{8}$/);assert.equal(first.topUp.status,'PENDING');assert.equal((await wallet()).wallet.availableVnd,'0');
  const send=(id,amount,secret='T'.repeat(64))=>{const raw=Buffer.from(JSON.stringify(payload({id,code:first.topUp.code,content:first.topUp.code,transferAmount:amount,transactionDate:new Date(Date.now()+7*3600000).toISOString().slice(0,19).replace('T',' ')})));return fetch(base+'/payments/sepay/wallet/test/webhook',{method:'POST',body:raw,headers:sign(raw,secret)});};
  assert.equal((await send(90001,500000,'WRONG'.repeat(8))).status,401);
  await json(await send(90002,499999));assert.equal((await wallet()).wallet.availableVnd,'0');
  for(const r of await Promise.all(Array.from({length:4},()=>send(90003,500000))))await json(r);
  await json(await send(90004,500000));
  assert.equal((await wallet()).wallet.availableVnd,'500000');assert.equal((await wallet()).wallet.scope,'DEMO');assert.equal((await wallet()).topUpProvider,'SEPAY_TEST');assert.equal((await jsonCall('GET','/wallet?scope=LIVE_LAB',customer.token)).wallet.availableVnd,'0');
  assert.equal((await call('POST','/wallet/topups',customer.token,{provider:'SEPAY_TEST',amountVnd:'100000'},k)).status,409);
  assert.equal((await call('POST','/wallet/topups',customer.token,{provider:'MOCK',amountVnd:'100000'},key())).status,400);
  assert.equal((await call('POST','/wallet/topups',customer.token,{provider:'SEPAY_LIVE',amountVnd:'100000'},key())).status,400);
 });
 async function book(day){const body=f.body('2035-05-'+day+'T02:00:00Z'),q=await jsonCall('POST','/bookings/preview-price',null,{branchId:f.branch.id,selections:body.selections});assert.equal(q.deposit,undefined);return json(await call('POST','/bookings',customer.token,{...body,depositQuote:q.walletDeposit.quote},key()),201);}
 await t.test('Booking holds 30% and eligible cancellation refunds once to the same demo wallet',async()=>{
  const b=await book('01');assert.equal((await wallet()).wallet.availableVnd,'365000');assert.equal((await wallet()).wallet.heldVnd,'135000');const row=await db.booking.findUniqueOrThrow({where:{id:b.id}});
  await jsonCall('POST','/bookings/'+b.id+'/cancel',customer.token,{expectedVersion:row.version,reason:'TEST refund'});assert.equal((await wallet()).wallet.availableVnd,'500000');assert.equal((await wallet()).wallet.heldVnd,'0');assert.equal(await db.depositRefund.count({where:{deposit:{bookingId:b.id}}}),1);
  receipt=await book('02');deposit=await db.bookingDeposit.findUniqueOrThrow({where:{bookingId:receipt.id}});assert.equal(deposit.status,'HELD');assert.equal(deposit.connectionId,null);
 });
 await t.test('Owner only enters bank details; admin approval does not require SePay',async()=>{
  account=await json(await call('POST','/wallet/businesses/'+f.business.id+'/accounts',f.ownerToken,{bankCode:'ACB',bankName:'ACB',accountNumber:'0000000099',accountName:'TEST OWNER'}),201);assert.equal(account.status,'PENDING');
  await json(await call('POST','/wallet/admin/businesses/'+f.business.id+'/accounts/'+account.id+'/verify',admin.token,{version:account.version}),201);
  assert.equal(await db.paymentConnection.count({where:{businessId:f.business.id}}),0);
  assert.equal((await call('POST','/wallet/businesses/'+f.business.id+'/withdrawals',f.ownerToken,{accountId:account.id,amountVnd:'135000'},key())).status,409);
 });
 await t.test('Completion releases held funds to the salon without inventing cash received',async()=>{
  const start=new Date(Date.now()+300000),end=new Date(+start+1800000);await db.$transaction(async tx=>{await tx.booking.update({where:{id:receipt.id},data:{startAt:start,endAt:end}});await tx.bookingService.updateMany({where:{bookingId:receipt.id},data:{startAt:start,endAt:end}});});
  let b=await db.booking.findUniqueOrThrow({where:{id:receipt.id}});await jsonCall('POST','/bookings/'+b.id+'/checkin',f.ownerToken,{expectedVersion:b.version});b=await db.booking.findUniqueOrThrow({where:{id:b.id}});
  await jsonCall('PATCH','/bookings/'+b.id+'/status',f.ownerToken,{status:'COMPLETED',expectedVersion:b.version});deposit=await db.bookingDeposit.findUniqueOrThrow({where:{id:deposit.id}});assert.equal(deposit.storeReceivedAt,null);assert.equal((await wallet()).wallet.heldVnd,'0');
  const summary=await jsonCall('GET','/wallet/businesses/'+f.business.id,f.ownerToken);assert.equal(summary.walletScope,'DEMO');assert.equal(summary.withdrawalBalances.available,'135000');
 });
 await t.test('Withdrawal locks the payable once; owner cannot approve; admin approval performs only mock payout',async()=>{
  const path='/wallet/businesses/'+f.business.id+'/withdrawals',body={accountId:account.id,amountVnd:'135000'},k=key();withdrawal=await jsonCall('POST',path,f.ownerToken,body,k);assert.equal(withdrawal.status,'PENDING_APPROVAL');assert.equal((await jsonCall('POST',path,f.ownerToken,body,k)).id,withdrawal.id);
  assert.equal((await call('POST',path,f.ownerToken,body,key())).status,409);assert.equal((await call('POST','/wallet/admin/withdrawals/'+withdrawal.id+'/approve',f.ownerToken,{version:withdrawal.version})).status,403);
  const done=await jsonCall('POST','/wallet/admin/withdrawals/'+withdrawal.id+'/approve',admin.token,{version:withdrawal.version});assert.equal(done.status,'SIMULATED_COMPLETED');assert.equal(done.attempts[0].provider,'MOCK');assert.match(done.attempts[0].reference,/^MOCK-/);
  const balances=(await jsonCall('GET',path,f.ownerToken)).balances;assert.equal(balances.available,'0');assert.equal(balances.completed,'135000');assert.equal(balances.locked,'0');
  assert.equal((await call('GET',path,foreign.token)).status,404);
 });
});
