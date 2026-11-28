const {currentClientFetch}=require('./current-client.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,createHash}=require('node:crypto'),{Client}=require('pg');

// Explicit isolated target only. Ordinary test discovery skips this suite;
// never load .env, infer DATABASE_URL or fall back to an existing application DB.
test('LOGIC-010 on explicitly isolated PostgreSQL and real Nest HTTP', {skip:!process.env.TEST_DATABASE_URL,timeout:150000}, async t=>{
 const url=new URL(process.env.TEST_DATABASE_URL),name=decodeURIComponent(url.pathname.slice(1));
 assert.match(name,/^beautybook_logic010_test_[a-z0-9_]+$/);assert.equal(process.env.TEST_DB_CONFIRM,name);assert.equal(process.env.DATABASE_URL,url.href);
 for(const key of Object.keys(process.env))assert.ok(!/^(SMTP_|GOOGLE_|AWS_|R2_|S3_)/.test(key),'External service configuration must not enter this test: '+key);
 const sql=new Client({connectionString:url.href,connectionTimeoutMillis:5000,query_timeout:15000});await sql.connect();
 assert.equal((await sql.query('SELECT current_database() AS name')).rows[0].name,name);
 assert.match((await sql.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0].marker,/^logic010:[a-f0-9-]{36}$/);
 const {S3Client}=require('@aws-sdk/client-s3'),originalS3=S3Client.prototype.send,objects=new Map();
 Object.assign(process.env,{R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',R2_ACCESS_KEY_ID:'TEST_ONLY',R2_SECRET_ACCESS_KEY:'TEST_ONLY',R2_BUCKET_NAME:'test-only',R2_ENDPOINT:'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',R2_KEY_PREFIX:'logic010-test'});
 S3Client.prototype.send=async function(command){const key=command.input.Key;switch(command.constructor.name){case'PutObjectCommand':objects.set(key,Buffer.from(command.input.Body));return{};case'GetObjectCommand':{const bytes=objects.get(key);if(!bytes)throw Object.assign(Error('TEST ONLY missing'),{name:'NoSuchKey'});return{Body:{transformToByteArray:async()=>bytes}};}case'DeleteObjectCommand':objects.delete(key);return{};default:throw Error('External transport is forbidden');}};
 const {Logger}=require('@nestjs/common');Logger.overrideLogger(false);
 let app;
 try{
  const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');
  app=await createApp();await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const {bookingFixture}=require('./booking-fixture.cjs'),f=await bookingFixture(db),foreign=await bookingFixture(db),admin=await f.account('PLATFORM_ADMIN'),customer=await f.account('CUSTOMER');
  const pdf=Buffer.from('%PDF-1.7\nSYNTHETIC LOGIC010 EVIDENCE\n%%EOF\n');
  const call=(method,route,body,token=f.ownerToken,key)=>currentClientFetch(base+'/api/v1/'+route,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const json=async(response,status)=>{const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;};
  const upload=async fixture=>{const form=new FormData();form.append('purpose','LEGAL_DOCUMENT');form.append('businessId',fixture.business.id);form.append('branchId',fixture.branch.id);form.append('file',new Blob([pdf],{type:'application/pdf'}),'test-only.pdf');return json(await currentClientFetch(base+'/api/v1/media/upload',{method:'POST',headers:{authorization:'Bearer '+fixture.ownerToken},body:form}),201);};
  const evidence=async fixture=>{const old=await upload(fixture),next=await upload(fixture);const document=await db.branchDocument.create({data:{branchId:fixture.branch.id,documentType:'BRANCH_REGISTRATION',mediaId:old.id,status:'APPROVED'}});await db.branch.update({where:{id:fixture.branch.id},data:{registrationType:'BUSINESS_LOCATION',contactPhone:'0900000000'}});return{old,next,document};};
  const files=await evidence(f),route='branches/'+f.branch.id+'/change-requests';
  const input=(fixture,media,address=fixture.branch.address,registrationType='BUSINESS_LOCATION')=>({address,districtId:fixture.branch.districtId,wardId:null,registrationType,mediaId:media.id,reason:'SYNTHETIC requested change'});
  const submit=(fixture,media,address,type)=>call('POST','branches/'+fixture.branch.id+'/change-requests',input(fixture,media,address,type),fixture.ownerToken);
  const review=(id,decision='APPROVE',version=0,note)=>call('POST','admin/branch-change-requests/'+id+'/review',{decision,expectedVersion:version,...(note?{note}:{})},admin.token);
  const valueHash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
  let request,bookings=[],plan;

  await t.test('migration history, JSON shape and original guards exist on PostgreSQL',async()=>{
   const fs=require('node:fs'),path=require('node:path'),migrationRoot=path.resolve(__dirname,'../../prisma/migrations');
   const expected=fs.readdirSync(migrationRoot).filter(name=>fs.existsSync(path.join(migrationRoot,name,'migration.sql'))).sort();
   const applied=(await sql.query('SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name')).rows.map(row=>row.migration_name);
   assert.deepEqual(applied,expected);
   assert.equal((await sql.query("SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid='branch_change_requests'::regclass AND contype='f'")).rows[0].n,5);
   assert.equal((await sql.query("SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname='public' AND indexname='branch_change_requests_one_pending_per_branch'")).rows[0].n,1);
   const before=await db.booking.findFirst({where:{branchLocationSnapshot:{equals:(await import('../../dist/generated/prisma/client.js')).Prisma.DbNull}}});assert.ok(before,'Pre-migration synthetic booking must exist');
   for(const snapshot of [null,{},[],{address:' ',wardId:null,districtId:null},{address:'TEST',wardId:1,districtId:null}]){
    await assert.rejects(sql.query('UPDATE bookings SET branch_location_snapshot=$1::jsonb WHERE id=$2',[JSON.stringify(snapshot),before.id]),error=>error.code==='23514');
   }
   assert.equal((await db.booking.findUnique({where:{id:before.id}})).branchLocationSnapshot,null);
  });

  await t.test('submission stores proposal/private evidence while live branch and approved PDF remain unchanged',async()=>{
   const before=await db.branch.findUnique({where:{id:f.branch.id}}),document=await db.branchDocument.findUnique({where:{id:files.document.id}});
   request=await json(await submit(f,files.next,'TEST ONLY proposed location'),201);
   assert.equal(request.status,'PENDING');assert.equal(request.previousMediaId,files.old.id);assert.equal(request.branch.status,'APPROVED');assert.equal(request.branch.address,before.address);
   assert.deepEqual(await db.branch.findUnique({where:{id:f.branch.id}}),before);assert.deepEqual(await db.branchDocument.findUnique({where:{id:document.id}}),document);
   assert.equal((await json(await call('POST','branches/'+f.branch.id,{address:'OTHER'}),404)).code,'NOT_FOUND');
   const direct=await json(await call('PATCH','branches/'+f.branch.id,{address:'TEST ONLY forbidden direct address'}),409);assert.equal(direct.code,'BRANCH_CHANGE_REVIEW_REQUIRED');
   assert.equal((await json(await submit(f,files.next,'TEST ONLY duplicate'),409)).code,'BRANCH_CHANGE_PENDING');
   assert.equal((await db.notificationOutbox.count({where:{aggregateId:request.id,eventType:'BRANCH_CHANGE_SUBMITTED'}})),1);
  });

  await t.test('private proposal and previous evidence are owner/admin-only through real HTTP transport',async()=>{
   for(const media of [files.old,files.next]){
    for(const token of [f.ownerToken,admin.token]){const response=await call('GET','media/'+media.id+'/content',null,token);assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);assert.deepEqual(Buffer.from(await response.arrayBuffer()),pdf);}
    assert.equal((await call('GET','media/'+media.id+'/content',null,foreign.ownerToken)).status,404);assert.equal((await call('GET','media/public/'+media.id,null,null)).status,404);
   }
   assert.equal((await call('POST',route,input(f,files.next),foreign.ownerToken)).status,403);
   assert.equal((await review(request.id,'REJECT',0)).status,400);
   assert.equal((await call('POST','admin/branch-change-requests/'+request.id+'/review',{decision:'APPROVE',expectedVersion:0},f.ownerToken)).status,403);
   const role=await db.role.findUniqueOrThrow({where:{code:'PLATFORM_ADMIN'}});await db.userRole.create({data:{userId:f.ownerUser.id,roleId:role.id}});
   assert.equal((await call('POST','admin/branch-change-requests/'+request.id+'/review',{decision:'APPROVE',expectedVersion:0},f.ownerToken)).status,403);
  });

  await t.test('rejection, withdrawal and stale-version decisions preserve approved data',async()=>{
   const branch=await db.branch.findUnique({where:{id:f.branch.id}}),document=await db.branchDocument.findUnique({where:{id:files.document.id}});
   assert.equal((await json(await review(request.id,'REJECT',0,'TEST ONLY rejected'),200)).status,'REJECTED');
   assert.equal((await review(request.id,'APPROVE',0)).status,409);
   assert.deepEqual(await db.branch.findUnique({where:{id:f.branch.id}}),branch);assert.deepEqual(await db.branchDocument.findUnique({where:{id:document.id}}),document);
   const next=await json(await submit(f,files.next,'TEST ONLY withdrawn location'),201);
   assert.equal((await json(await call('POST',route+'/'+next.id+'/withdraw',{expectedVersion:0}),200)).status,'WITHDRAWN');
   assert.equal((await call('POST',route+'/'+next.id+'/withdraw',{expectedVersion:0})).status,409);
  });

  await t.test('single and recurring booking HTTP flows persist server-owned location snapshots',async()=>{
   const single=await json(await call('POST','bookings',f.body('2050-02-01T09:00:00+07:00'),customer.token,'test-'+randomUUID()),201);bookings.push(single);
   const recipe={branchId:f.branch.id,selections:[{serviceId:f.service.id,quantity:1}],staffMode:'ANY_AVAILABLE',frequency:'WEEKLY',startDate:'2050-02-10',preferredTime:'09:10',occurrenceCount:2,contact:{name:'SYNTHETIC customer',phone:'0900000000'}};
   plan=await json(await call('POST','recurring',recipe,customer.token,'test-'+randomUUID()),201);
   for(const occurrence of plan.occurrences)bookings.push({id:occurrence.bookingId,version:0});
   for(const booking of bookings){const stored=await db.booking.findUniqueOrThrow({where:{id:booking.id}});assert.equal(stored.branchLocationSnapshot.address,f.branch.address);const detail=await json(await call('GET','bookings/'+booking.id,null,customer.token),200);assert.equal(detail.branch.address,f.branch.address);assert.equal(detail.branchLocationSnapshot,undefined);}
  });

  await t.test('location approval with held bookings is blocked with a safe typed HTTP impact error',async()=>{
   request=await json(await submit(f,files.next,'TEST ONLY location after appointments'),201);
   const before=valueHash(await db.branch.findUnique({where:{id:f.branch.id}}));
   const error=await json(await review(request.id),409);assert.equal(error.code,'BRANCH_CHANGE_ACTIVE_BOOKINGS');assert.equal(error.impact.activeBookings,3);assert.equal(error.impact.items,undefined);
   assert.equal((await db.branchChangeRequest.findUnique({where:{id:request.id}})).status,'PENDING');assert.equal(valueHash(await db.branch.findUnique({where:{id:f.branch.id}})),before);
   assert.equal((await json(await review(request.id,'REJECT',0,'TEST ONLY keep existing appointments'),200)).status,'REJECTED');
  });

  await t.test('registration-only approval is permitted with active bookings and preserves historical/current PDF access',async()=>{
   request=await json(await submit(f,files.next,f.branch.address,'ENTERPRISE_BRANCH'),201);
   assert.equal(request.impact.changesLocation,false);assert.equal((await json(await review(request.id),200)).status,'APPROVED');
   const branch=await db.branch.findUnique({where:{id:f.branch.id}});assert.equal(branch.address,f.branch.address);assert.equal(branch.registrationType,'ENTERPRISE_BRANCH');
   const document=await db.branchDocument.findUnique({where:{id:files.document.id}});assert.equal(document.mediaId,files.next.id);assert.equal(+document.createdAt,+files.document.createdAt);
   const result=await call('GET','media/'+files.old.id+'/content',null,admin.token);assert.equal(result.status,200);assert.deepEqual(Buffer.from(await result.arrayBuffer()),pdf);
   const worker=new(await import('../../dist/notifications/outbox.service.js')).OutboxService(app.get(PrismaService));
   for(const claim of await worker.claim(100))await worker.deliver(claim);
   const inbox=await json(await call('GET','notifications?state=all&page=1&limit=100'),200);const note=inbox.items.find(row=>row.type==='BRANCH_CHANGE_REVIEWED');assert.ok(note);assert.deepEqual(note.target,{kind:'BRANCH',id:f.branch.id});
  });

  await t.test('after appointments are resolved, applying location keeps booked addresses unchanged',async()=>{
   for(const booking of bookings){const row=await db.booking.findUnique({where:{id:booking.id}});await json(await call('POST','bookings/'+booking.id+'/cancel',{expectedVersion:row.version,reason:'TEST ONLY resolved by owner'}),200);}
   const before=await db.booking.findMany({where:{id:{in:bookings.map(row=>row.id)}},orderBy:{id:'asc'}});
   request=await json(await submit(f,files.next,'TEST ONLY applied new address','ENTERPRISE_BRANCH'),201);assert.equal(request.impact.activeBookings,0);assert.equal(request.impact.legacyBookingsRequiringSnapshot,0);
   await json(await review(request.id),200);
   assert.deepEqual(await db.booking.findMany({where:{id:{in:bookings.map(row=>row.id)}},orderBy:{id:'asc'}}),before);
   for(const booking of bookings)assert.equal((await json(await call('GET','bookings/'+booking.id,null,customer.token),200)).branch.address,f.branch.address);
   const next=await json(await call('POST','bookings',f.body('2050-03-01T09:00:00+07:00'),customer.token,'test-'+randomUUID()),201);
   assert.equal((await db.booking.findUnique({where:{id:next.id}})).branchLocationSnapshot.address,'TEST ONLY applied new address');
   await assert.rejects(sql.query("UPDATE bookings SET branch_location_snapshot=branch_location_snapshot||'{\"address\":\"TAMPERED\"}'::jsonb WHERE id=$1",[next.id]),error=>error.code==='23514');
  });

  await t.test('a terminal legacy booking with no snapshot blocks relocation and cannot be silently backfilled',async()=>{
   const legacy=await bookingFixture(db),files=await evidence(legacy),who=await legacy.account('CUSTOMER');
   const start=new Date('2050-04-01T02:00:00Z'),end=new Date(+start+1800000);
   const booking=await db.$transaction(async tx=>{
    const row=await tx.booking.create({data:{bookingCode:'TEST-'+randomUUID(),branchId:legacy.branch.id,customerId:who.profile.id,startAt:start,endAt:end,pendingExpiresAt:new Date(Date.now()+3600000),totalOriginalAmount:100,totalDiscountAmount:0,totalEstimatedAmount:100}});
    await tx.bookingService.create({data:{bookingId:row.id,selectionOrder:0,unitOrdinal:0,serviceId:legacy.service.id,staffId:legacy.staff[0].id,categorySnapshotId:legacy.service.categoryId,serviceNameSnapshot:'SYNTHETIC',categoryNameSnapshot:'SYNTHETIC',durationSnapshot:30,startAt:start,endAt:end,priceOriginalSnapshot:100,discountSnapshot:0,priceFinalSnapshot:100}});
    await tx.bookingContact.create({data:{bookingId:row.id,name:'SYNTHETIC',phone:'0900000000'}});await tx.bookingStatusHistory.create({data:{bookingId:row.id,actorId:who.user.id,toStatus:'PENDING'}});
    await tx.booking.update({where:{id:row.id},data:{status:'CANCELLED',version:{increment:1}}});await tx.bookingStatusHistory.create({data:{bookingId:row.id,actorId:legacy.ownerUser.id,fromStatus:'PENDING',toStatus:'CANCELLED'}});return row;
   });
   const proposal=await json(await submit(legacy,files.next,'TEST ONLY changed legacy address'),201);assert.equal(proposal.impact.activeBookings,0);assert.equal(proposal.impact.legacyBookingsRequiringSnapshot,1);
   const error=await json(await review(proposal.id),409);assert.equal(error.code,'BRANCH_CHANGE_LEGACY_SNAPSHOTS');
   await assert.rejects(sql.query('UPDATE bookings SET branch_location_snapshot=$1::jsonb WHERE id=$2',[JSON.stringify({address:legacy.branch.address,wardId:null,districtId:legacy.branch.districtId}),booking.id]),err=>err.code==='23514');
   assert.equal((await db.booking.findUnique({where:{id:booking.id}})).branchLocationSnapshot,null);assert.equal((await db.branch.findUnique({where:{id:legacy.branch.id}})).address,legacy.branch.address);
  });

  await t.test('concurrent submissions/reviews commit only one pending request, application and notification',async()=>{
   const race=await bookingFixture(db),media=await evidence(race),address='TEST ONLY concurrent address';
   const submissions=await Promise.all([submit(race,media.next,address),submit(race,media.next,address)]);assert.deepEqual(submissions.map(row=>row.status).sort(),[201,409]);
   const winner=await submissions.find(row=>row.status===201).json();assert.equal(await db.branchChangeRequest.count({where:{branchId:race.branch.id,status:'PENDING'}}),1);
   const outcomes=await Promise.all([review(winner.id),review(winner.id)]);assert.deepEqual(outcomes.map(row=>row.status).sort(),[200,409]);
   assert.equal(await db.notificationOutbox.count({where:{aggregateId:winner.id,eventType:'BRANCH_CHANGE_REVIEWED'}}),1);assert.equal(await db.auditLog.count({where:{entityId:winner.id,action:'BRANCH_CHANGE_REVIEWED'}}),1);
  });

  await t.test('booking creation and relocation serialize on a real PostgreSQL business-row barrier',async()=>{
   const race=await bookingFixture(db),media=await evidence(race),who=await race.account('CUSTOMER'),proposal=await json(await submit(race,media.next,'TEST ONLY race activation'),201);
   const observer=new Client({connectionString:url.href,connectionTimeoutMillis:5000});await observer.connect();let bookingCall,reviewCall;
   try{
    await sql.query('BEGIN');await sql.query('SELECT id FROM businesses WHERE id=$1 FOR UPDATE',[race.business.id]);
    bookingCall=call('POST','bookings',race.body('2050-05-01T09:00:00+07:00'),who.token,'test-'+randomUUID());reviewCall=review(proposal.id);
    // A second row writer may queue behind the first waiter rather than report
    // the gate PID directly. Count the real transitive wait graph, not only its
    // first edge, so this barrier proves both HTTP transactions are waiting.
    let blocked=false;for(let i=0;i<80;i++){const count=(await observer.query('WITH RECURSIVE waiting(pid) AS (SELECT pid FROM pg_stat_activity WHERE datname=$1 AND $2=ANY(pg_blocking_pids(pid)) UNION SELECT a.pid FROM pg_stat_activity a JOIN waiting w ON w.pid=ANY(pg_blocking_pids(a.pid)) WHERE a.datname=$1) SELECT count(DISTINCT pid)::int AS n FROM waiting',[name,sql.processID])).rows[0].n;if(count>=2){blocked=true;break;}await new Promise(resolve=>setTimeout(resolve,15));}
    assert.equal(blocked,true,'Both real transactions must reach the shared business lock');await sql.query('COMMIT');
    const [created,decision]=await Promise.all([bookingCall,reviewCall]);const booking=await json(created,201);assert.ok([200,409].includes(decision.status));
    if(decision.status===409)assert.equal((await decision.json()).code,'BRANCH_CHANGE_ACTIVE_BOOKINGS');
    const live=await db.branch.findUnique({where:{id:race.branch.id}}),stored=await db.booking.findUnique({where:{id:booking.id}});assert.equal(stored.branchLocationSnapshot.address,live.address);
    assert.equal((await db.branchChangeRequest.findUnique({where:{id:proposal.id}})).status,decision.status===200?'APPROVED':'PENDING');
   }finally{await sql.query('ROLLBACK');await Promise.allSettled([bookingCall,reviewCall].filter(Boolean));await observer.end();}
  });

  await t.test('a real SQL outbox failure rolls back the proposal, audit and live information together',async()=>{
   const before={requests:await db.branchChangeRequest.count({where:{branchId:foreign.branch.id}}),audit:await db.auditLog.count({where:{branchId:foreign.branch.id}})},media=await evidence(foreign),query=Client.prototype.query;let injected=false;
   const auditBefore=await db.auditLog.count({where:{branchId:foreign.branch.id}});
   Client.prototype.query=function(config,...args){const text=typeof config==='string'?config:config?.text,values=typeof config==='object'?config.values:args[0];if(!injected&&/INSERT INTO .*notification_outboxs/i.test(text??'')&&values?.includes('BRANCH_CHANGE_SUBMITTED')){injected=true;return query.call(this,"DO $$ BEGIN RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='TEST ONLY outbox failure'; END $$");}return query.call(this,config,...args);};
   try{assert.equal((await submit(foreign,media.next,'TEST ONLY rollback address')).status,500);}finally{Client.prototype.query=query;}
   assert.equal(injected,true);assert.equal(await db.branchChangeRequest.count({where:{branchId:foreign.branch.id}}),before.requests);assert.equal(await db.auditLog.count({where:{branchId:foreign.branch.id}}),auditBefore);assert.equal((await db.branch.findUnique({where:{id:foreign.branch.id}})).address,foreign.branch.address);
  });
 }finally{if(app)await app.close();await sql.end();S3Client.prototype.send=originalS3;}
});
