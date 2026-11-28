const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
test('Android registration, atomic push fanout, retries, account transfer, revocation and reminder dedupe use PostgreSQL',async()=>{
  const previous=process.env.PUSH_ENABLED;process.env.PUSH_ENABLED='true';
  const s=await require('./outbox-fixture.cjs').outboxSetup(),{app,db,f,call,worker:outbox}=s;
  const {PushWorker}=await import('../../dist/notifications/push.worker.js'),{FcmService,FcmFailure}=await import('../../dist/notifications/fcm.service.js');
  const push=app.get(PushWorker),fcm=app.get(FcmService),original=fcm.send,sent=[];let failure=null;
  fcm.send=async message=>{if(failure)throw failure;sent.push(message)};
  try{
    const customer=await f.account('CUSTOMER'),other=await f.account('CUSTOMER'),installationId=randomUUID(),token='TEST_ONLY_FCM_TOKEN_'+randomUUID();
    const register=async(user=customer,patch={})=>call('POST','notifications/push/devices',{installationId,platform:'android',token,...patch},user.token);
    let response=await register();assert.equal(response.status,201,await response.clone().text());assert.equal((await response.json()).enabled,true);
    const device=await db.pushDevice.findUnique({where:{tokenHash:require('node:crypto').createHash('sha256').update(token).digest('hex')}});assert.equal(device.userId,customer.user.id);
    assert.equal((await register(customer,{userId:other.user.id})).status,400);assert.equal((await register(customer,{platform:'ios'})).status,400);
    assert.equal((await call('POST','notifications/push/devices',{installationId,platform:'android',token},f.ownerToken)).status,403);
    response=await call('POST','bookings',f.body('2068-10-01T09:00:00+07:00',f.staff[0].id),customer.token);assert.equal(response.status,201,await response.clone().text());const booking=await response.json();
    response=await call('PATCH',`bookings/${booking.id}/status`,{status:'CONFIRMED',expectedVersion:0});assert.equal(response.status,200,await response.clone().text());
    await outbox.runBatch();assert.equal(await db.pushDelivery.count(),1);await outbox.runBatch();assert.equal(await db.pushDelivery.count(),1);
    await Promise.all([push.runBatch(),new PushWorker(s.provider,fcm).runBatch()]);assert.equal(sent.length,1);assert.equal(sent[0].userId,customer.user.id);assert.equal(await db.pushDelivery.count({where:{status:'DELIVERED'}}),1);
    const first=await db.pushDelivery.findFirst();await db.pushDelivery.update({where:{id:first.id},data:{status:'PENDING',availableAt:new Date(0),attempts:0}});
    failure=new FcmFailure('FCM_503',true);await push.runBatch();const retry=await db.pushDelivery.findUnique({where:{id:first.id}});assert.equal(retry.status,'PENDING');assert(retry.availableAt>new Date());
    failure=null;await db.pushDelivery.update({where:{id:first.id},data:{availableAt:new Date(0)}});assert.equal((await register(other)).status,201);await push.runBatch();assert.equal(sent.length,1,'Reassigned installation must not get the old account push');
    assert.equal((await register()).status,201);await db.pushDelivery.update({where:{id:first.id},data:{status:'PENDING',availableAt:new Date(0)}});await db.userSession.update({where:{id:customer.session.id},data:{revokedAt:new Date()}});await push.runBatch();assert.equal(sent.length,1,'Logged-out sessions must not receive pushes');
    await db.userSession.update({where:{id:customer.session.id},data:{revokedAt:null}});await db.pushDelivery.update({where:{id:first.id},data:{status:'PENDING',availableAt:new Date(0)}});failure=new FcmFailure('UNREGISTERED',false,true);await push.runBatch();assert.equal((await db.pushDevice.findUnique({where:{id:device.id}})).active,false);failure=null;
    await register();const startAt=new Date(Date.now()+30*60000);await db.$transaction(async tx=>{await tx.$executeRawUnsafe('SET CONSTRAINTS ALL DEFERRED');await tx.bookingService.updateMany({where:{bookingId:booking.id},data:{startAt,endAt:new Date(+startAt+30*60000)}});await tx.booking.update({where:{id:booking.id},data:{startAt,endAt:new Date(+startAt+30*60000)}});});
    push.lastReminderScan=0;await push.runBatch();push.lastReminderScan=0;await push.runBatch();assert.equal(await db.notificationOutbox.count({where:{eventType:'BOOKING_REMINDER',bookingId:booking.id}}),1);
    await outbox.runBatch();await db.booking.update({where:{id:booking.id},data:{status:'CANCELLED'}});const count=sent.length;await push.runBatch();assert.equal(sent.length,count,'Cancelled bookings suppress pending reminder pushes');
  }finally{fcm.send=original;await app.close();if(previous===undefined)delete process.env.PUSH_ENABLED;else process.env.PUSH_ENABLED=previous;}
});
