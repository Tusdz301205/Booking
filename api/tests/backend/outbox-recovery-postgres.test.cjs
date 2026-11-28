const {currentClientFetch}=require('./current-client.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{Client}=require('pg');

test('LOGIC-008 recovery on explicitly isolated PostgreSQL and real HTTP',{skip:!process.env.TEST_DATABASE_URL,timeout:150000},async t=>{
 const url=new URL(process.env.TEST_DATABASE_URL),name=decodeURIComponent(url.pathname.slice(1));
 assert.match(name,/^beautybook_logic010_test_[a-z0-9_]+$/);assert.equal(process.env.TEST_DB_CONFIRM,name);assert.equal(process.env.DATABASE_URL,url.href);
 for(const key of Object.keys(process.env))assert.ok(!/^(SMTP_|GOOGLE_|AWS_|R2_|S3_)/.test(key));
 const sql=new Client({connectionString:url.href,connectionTimeoutMillis:5000,query_timeout:15000});await sql.connect();
 assert.equal((await sql.query('SELECT current_database() AS name')).rows[0].name,name);
 assert.match((await sql.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0].marker,/^logic010:[a-f0-9-]{36}$/);
 const {S3Client}=require('@aws-sdk/client-s3'),originalStorage=S3Client.prototype.send;
 Object.assign(process.env,{R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',R2_ACCESS_KEY_ID:'TEST_ONLY',R2_SECRET_ACCESS_KEY:'TEST_ONLY',R2_BUCKET_NAME:'test-only',R2_ENDPOINT:'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'});
 S3Client.prototype.send=async()=>{throw Error('External storage transport is forbidden in this suite');};
 require('@nestjs/common').Logger.overrideLogger(false);
 let app;
 try{
  const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js'),{OutboxService}=await import('../../dist/notifications/outbox.service.js');
  const {notificationTemplate}=await import('../../dist/notifications/notification-template.js');
  app=await createApp();await app.listen(0,'127.0.0.1');const base=await app.getUrl(),provider=app.get(PrismaService),db=provider.client,outbox=app.get(OutboxService);
  const f=await require('./booking-fixture.cjs').bookingFixture(db),admin=await f.account('PLATFORM_ADMIN'),otherAdmin=await f.account('PLATFORM_ADMIN'),customer=await f.account('CUSTOMER');
  const call=(method,path,body,token=admin.token)=>currentClientFetch(base+'/api/v1/admin/notification-outbox'+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const json=async(response,status)=>{const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;};
  const event=patch=>db.notificationOutbox.create({data:{eventType:'BUSINESS_REVIEWED',aggregateId:f.business.id,userId:f.ownerUser.id,dedupeKey:'TEST_ONLY:'+randomUUID(),status:'FAILED',attempts:8,payload:{secret:'PRIVATE_NOT_FOR_ADMIN_UI',reviewNote:'PRIVATE_NOTE'},...patch}});
  const input=row=>({expectedAttempts:row.attempts,expectedUpdatedAt:row.updatedAt.toISOString(),reason:'TEST ONLY resolved original failure'});
  let valid;

  await t.test('Admin-only lists/details expose bounded safe metadata and current source; invalid DTO is rejected before writes',async()=>{
   valid=await event({});
   const list=await json(await call('GET','?page=1&limit=20'),200),row=list.items.find(i=>i.id===valid.id);assert.ok(row.eligible);assert.equal(row.target.kind,'BUSINESS');assert.equal(row.target.id,f.business.id);assert.equal(row.target.name,f.business.name);assert.deepEqual(row.recipient,{fullName:f.ownerUser.fullName,email:f.ownerUser.email});
   for(const key of ['payload','dedupeKey','userId','notificationId','lockedUntil'])assert.equal(row[key],undefined);assert.doesNotMatch(JSON.stringify(list),/PRIVATE_NOT_FOR_ADMIN_UI|PRIVATE_NOTE/);
   assert.equal((await call('GET','',null,f.ownerToken)).status,403);assert.equal((await call('GET','/'+valid.id,null,customer.token)).status,403);assert.equal((await call('GET','',null,null)).status,401);
   assert.equal((await call('GET','?limit=21')).status,400);assert.equal((await call('GET','/not-a-uuid')).status,400);
   for(const patch of [{reason:' '},{reason:'a'.repeat(501)},{expectedAttempts:7},{expectedAttempts:2147483647},{expectedUpdatedAt:'2026-10-27'},{payload:{}},{reason:null}])assert.equal((await call('POST','/'+valid.id+'/requeue',{...input(valid),...patch})).status,400);
   assert.equal(await db.auditLog.count({where:{entityId:valid.id}}),0);assert.deepEqual(await db.notificationOutbox.findUnique({where:{id:valid.id}}),valid);
  });

  await t.test('eligible recovery keeps immutable event and counter, writes one audit and rejects duplicate/stale requests',async()=>{
   const response=await json(await call('POST','/'+valid.id+'/requeue',input(valid)),200);assert.equal(response.additionalAttempts,1);assert.equal(response.attempts,8);assert.equal(response.status,'PENDING');
   const stored=await db.notificationOutbox.findUnique({where:{id:valid.id}});
   for(const key of Object.keys(valid))if(!['status','availableAt','updatedAt'].includes(key))assert.deepEqual(stored[key],valid[key]);
   assert.ok(+stored.updatedAt>+valid.updatedAt);assert.equal((await call('POST','/'+valid.id+'/requeue',input(valid))).status,409);
   const audits=await db.auditLog.findMany({where:{entityId:valid.id,action:'OUTBOX_RECOVERY_REQUESTED'}});assert.equal(audits.length,1);assert.equal(audits[0].actorId,admin.user.id);assert.equal(audits[0].metadata.attempts,8);
   const claim=(await outbox.claim(100)).find(c=>c.id===valid.id);assert.ok(claim);assert.equal(claim.attempts,9);
   await outbox.fail(claim,Error('TEST ONLY retry failed'));assert.equal((await db.notificationOutbox.findUnique({where:{id:valid.id}})).status,'FAILED');
   assert.ok(!(await outbox.claim(100)).some(c=>c.id===valid.id));assert.equal((await call('POST','/'+valid.id+'/requeue',input(valid))).status,409);
   const latest=await db.notificationOutbox.findUnique({where:{id:valid.id}});await json(await call('POST','/'+valid.id+'/requeue',input(latest)),200);
   const next=(await outbox.claim(100)).find(c=>c.id===valid.id);assert.equal(next.attempts,10);assert.equal(await outbox.fail(claim,Error('TEST ONLY old worker')),false);assert.equal(await outbox.deliver(next),true);
   assert.equal(await db.notification.count({where:{dedupeKey:valid.dedupeKey}}),1);const delivered=await db.notificationOutbox.findUnique({where:{id:valid.id}});assert.equal((await call('POST','/'+valid.id+'/requeue',input(delivered))).status,409);
  });

  await t.test('ineligible events remain FAILED: invalid type/source/recipient/grant, exhausted counter or conflicting inbox',async()=>{
   const foreign=await f.account('CUSTOMER');
   const cases=[{attempts:1},{attempts:2147483647},{eventType:'UNKNOWN_EVENT'},{aggregateId:randomUUID()},{userId:foreign.user.id}];
   for(const patch of cases){const row=await event(patch),detail=await json(await call('GET','/'+row.id),200);assert.equal(detail.eligible,false);assert.ok(detail.blockedReason);assert.equal((await call('POST','/'+row.id+'/requeue',input(row))).status,patch.attempts===1||patch.attempts===2147483647?400:409);assert.deepEqual(await db.notificationOutbox.findUnique({where:{id:row.id}}),row);}
   const collision=await event({});await db.notification.create({data:{...notificationTemplate({...collision,payload:null}),userId:foreign.user.id,dedupeKey:collision.dedupeKey}});
   assert.equal((await json(await call('GET','/'+collision.id),200)).blockedReason,'INBOX_CONFLICT');assert.equal((await call('POST','/'+collision.id+'/requeue',input(collision))).status,409);
   await db.user.update({where:{id:f.ownerUser.id},data:{isActive:false}});const inactive=await event({});assert.equal((await json(await call('GET','/'+inactive.id),200)).blockedReason,'INVALID_RECIPIENT');assert.equal((await call('POST','/'+inactive.id+'/requeue',input(inactive))).status,409);await db.user.update({where:{id:f.ownerUser.id},data:{isActive:true}});
   const grants=await db.userRole.findMany({where:{userId:f.ownerUser.id}});await db.userRole.updateMany({where:{userId:f.ownerUser.id},data:{expiresAt:new Date(Date.now()-60000)}});
   const revoked=await event({});assert.equal((await json(await call('GET','/'+revoked.id),200)).blockedReason,'SOURCE_OR_ACCESS_CHANGED');assert.equal((await call('POST','/'+revoked.id+'/requeue',input(revoked))).status,409);
   for(const grant of grants)await db.userRole.update({where:{id:grant.id},data:{expiresAt:grant.expiresAt}});
  });

  await t.test('two Admins and a lost HTTP response cannot grant two additional attempts for the same reviewed version',async()=>{
   const row=await event({}),answers=await Promise.all([call('POST','/'+row.id+'/requeue',input(row)),call('POST','/'+row.id+'/requeue',input(row),otherAdmin.token)]);
   assert.deepEqual(answers.map(r=>r.status).sort(),[200,409]);assert.equal(await db.auditLog.count({where:{entityId:row.id}}),1);
   // Deliberately discard a committed receipt, then issue the same command.
   const lost=await event({});const receipt=await call('POST','/'+lost.id+'/requeue',input(lost));assert.equal(receipt.status,200);await receipt.arrayBuffer();
   assert.equal((await call('POST','/'+lost.id+'/requeue',input(lost))).status,409);assert.equal(await db.auditLog.count({where:{entityId:lost.id}}),1);
  });

  await t.test('matching existing inbox retains readAt and identity; recovery never recreates or rewrites it',async()=>{
   const row=await event({}),note=await db.notification.create({data:{...notificationTemplate({...row,payload:null}),userId:row.userId,dedupeKey:row.dedupeKey,readAt:new Date()}});
   await json(await call('POST','/'+row.id+'/requeue',input(row)),200);const claim=(await outbox.claim(100)).find(c=>c.id===row.id);assert.ok(claim);assert.equal(await outbox.deliver(claim),true);
   assert.deepEqual(await db.notification.findUnique({where:{id:note.id}}),note);assert.equal(await db.notification.count({where:{dedupeKey:row.dedupeKey}}),1);
   assert.equal((await db.notificationOutbox.findUnique({where:{id:row.id}})).notificationId,note.id);
  });

  await t.test('audit SQL failure rolls back requeue atomically without changing original event or inbox',async()=>{
   const row=await event({}),original=Client.prototype.query;let injected=false;
   Client.prototype.query=function(config,...args){const text=typeof config==='string'?config:config?.text;if(!injected&&/INSERT INTO .*audit_logs/i.test(text??'')){injected=true;return original.call(this,'SELECT 1/0');}return original.call(this,config,...args);};
   try{assert.equal((await call('POST','/'+row.id+'/requeue',input(row))).status,500);}finally{Client.prototype.query=original;}
   assert.equal(injected,true);assert.deepEqual(await db.notificationOutbox.findUnique({where:{id:row.id}}),row);assert.equal(await db.auditLog.count({where:{entityId:row.id}}),0);assert.equal(await db.notification.count({where:{dedupeKey:row.dedupeKey}}),0);
  });

  await t.test('booking, operational, branch and branch-change targets derive from actual tenant and recipient relations',async()=>{
   const response=await currentClientFetch(base+'/api/v1/bookings',{method:'POST',headers:{authorization:'Bearer '+customer.token,'content-type':'application/json','idempotency-key':'test-'+randomUUID()},body:JSON.stringify(f.body('2050-07-01T09:00:00+07:00'))});
   const booked=await json(response,201),receptionist=await f.account('RECEPTIONIST',{businessId:f.business.id,branchId:f.branch.id});
   for(const [eventType,userId] of [['BOOKING_CREATED',f.ownerUser.id],['BOOKING_CREATED',receptionist.user.id],['BOOKING_CONFIRMED',customer.user.id],['BOOKING_CANCELLED',customer.user.id],['BOOKING_CANCELLED',receptionist.user.id]]){
    const row=await event({eventType,aggregateId:booked.id,bookingId:booked.id,userId}),detail=await json(await call('GET','/'+row.id),200);assert.equal(detail.eligible,true);assert.equal(detail.target.id,booked.id);assert.equal(detail.target.kind,'BOOKING');await json(await call('POST','/'+row.id+'/requeue',input(row)),200);
   }
   const invalid=await event({eventType:'BOOKING_CONFIRMED',aggregateId:booked.id,bookingId:booked.id,userId:f.ownerUser.id});assert.equal((await json(await call('GET','/'+invalid.id),200)).eligible,false);assert.equal((await call('POST','/'+invalid.id+'/requeue',input(invalid))).status,409);
   const branch=await event({eventType:'BRANCH_REVIEWED',aggregateId:f.branch.id});assert.equal((await json(await call('GET','/'+branch.id),200)).target.id,f.branch.id);
   const media=await db.mediaFile.create({data:{purpose:'LEGAL_DOCUMENT',storageKey:randomUUID()+'.bin',mimeType:'application/pdf',sizeBytes:10,sha256:'a'.repeat(64),visibility:'PRIVATE',businessId:f.business.id,branchId:f.branch.id,uploaderId:f.ownerUser.id}});
   const proposal=await db.branchChangeRequest.create({data:{branchId:f.branch.id,mediaId:media.id,requestedById:f.ownerUser.id,baseSnapshot:{address:'SYNTHETIC'},proposedSnapshot:{address:'SYNTHETIC proposed'}}});
   for(const eventType of ['BRANCH_CHANGE_SUBMITTED','BRANCH_CHANGE_REVIEWED','BRANCH_CHANGE_WITHDRAWN']){const row=await event({eventType,aggregateId:proposal.id}),detail=await json(await call('GET','/'+row.id),200);assert.equal(detail.eligible,true);assert.equal(detail.target.id,f.branch.id);assert.equal(detail.target.status,'PENDING');}
   const foreign=await event({eventType:'BRANCH_CHANGE_SUBMITTED',aggregateId:proposal.id,userId:customer.user.id});assert.equal((await json(await call('GET','/'+foreign.id),200)).eligible,false);
  });

  await t.test('revoked/expired Admin sessions and role grants are checked again after the outbox lock wait',async()=>{
   for(const mode of ['session','grant']){
    const actor=await f.account('PLATFORM_ADMIN'),row=await event({}),holder=new Client({connectionString:url.href});await holder.connect();await holder.query('BEGIN');await holder.query('SELECT id FROM notification_outboxs WHERE id=$1 FOR UPDATE',[row.id]);
    const expiresAt=new Date(Date.now()+1800);
    if(mode==='session')await db.userSession.update({where:{id:actor.session.id},data:{expiresAt}});else await db.userRole.updateMany({where:{userId:actor.user.id},data:{expiresAt}});
    const pending=call('POST','/'+row.id+'/requeue',input(row),actor.token);let blocked=false;
    try{for(let n=0;n<80;n++){const waiting=await sql.query('SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))',[holder.processID]);if(waiting.rows[0].n){blocked=true;break;}await new Promise(r=>setTimeout(r,25));}assert.equal(blocked,true);
     await new Promise(r=>setTimeout(r,Math.max(0,+expiresAt-Date.now()+50)));
    }finally{await holder.query('COMMIT');await holder.end();}
    assert.equal((await pending).status,mode==='session'?401:403);assert.deepEqual(await db.notificationOutbox.findUnique({where:{id:row.id}}),row);assert.equal(await db.auditLog.count({where:{entityId:row.id}}),0);
    const fresh=await event({});assert.equal((await call('POST','/'+fresh.id+'/requeue',input(fresh),actor.token)).status,mode==='session'?401:403);assert.deepEqual(await db.notificationOutbox.findUnique({where:{id:fresh.id}}),fresh);
   }
  });
 }finally{S3Client.prototype.send=originalStorage;if(app)await app.close();await sql.end();}
});
