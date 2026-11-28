const {currentClientFetch}=require('./current-client.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');const {activeBooking}=require('./db-fixtures.cjs');
test('HTTP weekly hours use HCMC times, atomic validation and conflict warnings without deleting bookings',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const call=(method,path,data,token)=>currentClientFetch(base+'/api/v1/'+path,{method,headers:{...(data?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const owner=async()=>{const email=randomUUID()+'@example.invalid',password='TEST ONLY hours password';assert.equal((await call('POST','auth/register',{email,password,fullName:'TEST ONLY hours',accountType:'BUSINESS_OWNER'})).status,201);const result=await call('POST','auth/login',{email,password});assert.equal(result.status,200);return result.json();};
  const a=await owner(),b=await owner();const businessResult=await call('POST','business',{name:'TEST ONLY hours business'},a.accessToken);assert.equal(businessResult.status,201);const business=await businessResult.json();await db.business.update({where:{id:business.id},data:{status:'APPROVED'}});const branchResult=await call('POST','branches/business/'+business.id,{name:'TEST ONLY branch',address:'SYNTHETIC'},a.accessToken);assert.equal(branchResult.status,201);const branch=await branchResult.json(),path='branches/'+branch.id+'/working-hours';
  assert.equal((await call('GET',path)).status,404);const initial=await call('GET',path+'/manage',null,a.accessToken);assert.equal(initial.status,200);assert.deepEqual(await initial.json(),{configured:false,days:[]});
  const days=Array.from({length:7},(_,dayOfWeek)=>({dayOfWeek,isOff:false,openTime:'09:00',closeTime:'17:00'}));
  assert.equal((await call('PUT',path,{days},b.accessToken)).status,403);
  const created=await call('PUT',path,{days},a.accessToken);assert.equal(created.status,200);assert.equal((await created.json()).conflictCount,0);assert.equal(await db.branchWorkingHour.count({where:{branchId:branch.id}}),7);
  for(const invalid of [days.slice(1),days.map(()=>days[0]),days.map(d=>({...d,openTime:'17:00',closeTime:'09:00'})),days.map(d=>({...d,openTime:'24:00',closeTime:'24:00'})),days.map(d=>({...d,isOff:true})),days.map(d=>({...d,openTime:undefined}))])assert.equal((await call('PUT',path,{days:invalid},a.accessToken)).status,400);
  assert.equal((await db.branchWorkingHour.findFirstOrThrow({where:{branchId:branch.id}})).openMinute,540);
  const booking=await activeBooking(db,branch),off=days.map(d=>({dayOfWeek:d.dayOfWeek,isOff:true}));const changed=await call('PUT',path,{days:off},a.accessToken);assert.equal(changed.status,200);const warnings=await changed.json();assert.equal(warnings.conflictCount,1);assert.equal(warnings.conflicts[0].id,booking.id);assert.equal(warnings.existingBookingsPreserved,true);
  const preserved=await db.booking.findUniqueOrThrow({where:{id:booking.id}});assert.equal(preserved.status,'PENDING');assert.equal(+preserved.startAt,+booking.startAt);
  await db.branchHoliday.create({data:{branchId:branch.id,date:new Date('2050-03-01T00:00:00Z'),mode:'OVERRIDE',openMinute:0,closeMinute:1440}});
  const overridden=await call('PUT',path,{days:off},a.accessToken);assert.equal(overridden.status,200);assert.equal((await overridden.json()).conflictCount,0);
  const full=await call('PUT',path,{days:days.map(d=>({...d,openTime:'00:00',closeTime:'24:00'}))},a.accessToken);assert.equal(full.status,200);assert.equal((await full.json()).days[0].closeTime,'24:00');
 }finally{await app.close();}
});
