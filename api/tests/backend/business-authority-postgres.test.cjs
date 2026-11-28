const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{setTimeout:delay}=require('node:timers/promises'),{Client}=require('pg');
const root=path.resolve(__dirname,'../..');const {bookingFixture}=require(path.join(root,'tests/backend/booking-fixture.cjs'));
test('Business mutations reject revoked, disabled or expired authority after a resource wait', {timeout:60000},async()=>{
 await require('./isolated-db.cjs').isolatedDatabase();
 Object.assign(process.env,{R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',R2_ACCESS_KEY_ID:'TEST_ONLY',R2_SECRET_ACCESS_KEY:'TEST_ONLY',R2_BUCKET_NAME:'test-only',R2_ENDPOINT:'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'});
 const {pathToFileURL}=require('node:url');require('@nestjs/common').Logger.overrideLogger(false);const {createApp}=await import(pathToFileURL(path.join(root,'dist/main.js')).href);const {PrismaService}=await import(pathToFileURL(path.join(root,'dist/prisma/prisma.service.js')).href);
 const app=await createApp(),barrier=new Client({connectionString:process.env.TEST_DATABASE_URL}),observer=new Client({connectionString:process.env.TEST_DATABASE_URL}),evidence=[];
 try{await app.listen(0,'127.0.0.1');await barrier.connect();await observer.connect();const db=app.get(PrismaService).client,base=await app.getUrl(),pid=(await barrier.query('SELECT pg_backend_pid() pid')).rows[0].pid;
 for(const [target,kind] of ['business','branch'].flatMap(target=>['revoke','disable','expire'].map(kind=>[target,kind]))){const f=await bookingFixture(db,1);if(kind==='expire')await db.userSession.update({where:{id:f.ownerSession.id},data:{expiresAt:new Date(Date.now()+1600)}});
 await barrier.query('BEGIN');let response;
 try{await barrier.query('SELECT id FROM businesses WHERE id=$1 FOR UPDATE',[f.business.id]);const route=target==='business'?'/business/'+f.business.id:'/branches/business/'+f.business.id;const body=target==='business'?{name:'TEST ONLY after '+kind}:{name:'TEST ONLY after '+kind,address:'TEST ONLY audit address',contactPhone:'0000000000',registrationType:'BUSINESS_LOCATION',districtId:f.branch.districtId};const pending=fetch(base+'/api/v1'+route,{method:target==='business'?'PATCH':'POST',headers:{authorization:'Bearer '+f.ownerToken,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
 let blocked=false;for(let i=0;i<250;i++){if((await observer.query('SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))',[pid])).rowCount){blocked=true;break;}await delay(10);}assert.ok(blocked,'HTTP passed guard and reached PostgreSQL resource wait');
 if(kind==='revoke')await observer.query('UPDATE user_sessions SET revoked_at=clock_timestamp() WHERE id=$1',[f.ownerSession.id]);
 if(kind==='disable')await observer.query('UPDATE users SET is_active=false WHERE id=$1',[f.ownerUser.id]);
 if(kind==='expire')await delay(1800);
 await barrier.query('COMMIT');response=await pending;
 }finally{await barrier.query('ROLLBACK');}
 const current=target==='business'?await db.business.findUniqueOrThrow({where:{id:f.business.id}}):await db.branch.findFirst({where:{businessId:f.business.id,name:'TEST ONLY after '+kind}}),body=await response.json();
 evidence.push({target,kind,httpStatus:response.status,expectedSafeStatus:401,dataWritten:current?.name==='TEST ONLY after '+kind,auditRows:await db.auditLog.count({where:{businessId:f.business.id,action:target==='business'?'BUSINESS_UPDATE':'BRANCH_CREATE'}})});
 assert.equal(response.status,401,JSON.stringify(body));assert.notEqual(current?.name,'TEST ONLY after '+kind);assert.equal(evidence.at(-1).auditRows,0);
 }

 }finally{await barrier.end();await observer.end();await app.close();}
});

test('Natural session expiry after business or hours writes still rolls back the transaction before commit',{timeout:40000},async()=>{
 await require('./isolated-db.cjs').isolatedDatabase();
 const {PrismaService}=await import('../../dist/prisma/prisma.service.js'),{BusinessesService}=await import('../../dist/businesses/businesses.service.js'),{BranchHoursService}=await import('../../dist/branches/branch-hours.service.js');
 const prisma=new PrismaService();
 try {
  for(const target of ['business','hours']){
   const db=prisma.client,f=await bookingFixture(db,0),expiry=Date.now()+2200;
   await db.userSession.update({where:{id:f.ownerSession.id},data:{expiresAt:new Date(expiry)}});
   let auditVisited=false;
   const wrapped={client:{$transaction:(_work,options)=>db.$transaction(async tx=>{
    const models=new Proxy(tx,{get:(obj,key)=>key==='auditLog'?{create:async args=>{const result=await tx.auditLog.create(args);auditVisited=true;await delay(Math.max(0,expiry-Date.now()+30));return result;}}:Reflect.get(obj,key)});
    return _work(models);
   },options)}};
   const actor={userId:f.ownerUser.id,sessionId:f.ownerSession.id};
   const operation=target==='business'?new BusinessesService(wrapped).update(actor,f.business.id,{name:'TEST ONLY must roll back'}):new BranchHoursService(wrapped).replace(actor,f.branch.id,Array.from({length:7},(_,dayOfWeek)=>({dayOfWeek,isOff:false,openTime:'10:00',closeTime:'16:00'})));
   await assert.rejects(operation,e=>e.getStatus?.()===401);
   assert.equal(auditVisited,true,'Expiry is evaluated after writes, not only before them');
   assert.equal(await db.auditLog.count({where:{businessId:f.business.id,action:target==='business'?'BUSINESS_UPDATE':'BRANCH_HOURS_UPDATE'}}),0);
   assert.equal((await db.business.findUniqueOrThrow({where:{id:f.business.id}})).name,f.business.name);
   if(target==='hours')assert.ok((await db.branchWorkingHour.findMany({where:{branchId:f.branch.id}})).every(row=>row.openMinute===540));
  }
 } finally {await prisma.onModuleDestroy();}
});
