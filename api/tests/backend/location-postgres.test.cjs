const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{Client}=require('pg');
test('LOGIC-005 isolated PostgreSQL, real public HTTP and actual Mobile adapter',{skip:!process.env.TEST_DATABASE_URL,timeout:120000},async t=>{
 const url=new URL(process.env.TEST_DATABASE_URL),name=decodeURIComponent(url.pathname.slice(1));assert.match(name,/^beautybook_logic010_test_[a-z0-9_]+$/);assert.equal(process.env.TEST_DB_CONFIRM,name);assert.equal(process.env.DATABASE_URL,url.href);
 for(const key of Object.keys(process.env))assert.ok(!/^(SMTP_|GOOGLE_|AWS_|R2_|S3_)/.test(key));
 const sql=new Client({connectionString:url.href,connectionTimeoutMillis:5000,query_timeout:15000});await sql.connect();assert.equal((await sql.query('SELECT current_database() name')).rows[0].name,name);assert.match((await sql.query("SELECT shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0].marker,/^logic010:[a-f0-9-]{36}$/);
 const {S3Client}=require('@aws-sdk/client-s3'),original=S3Client.prototype.send;Object.assign(process.env,{R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',R2_ACCESS_KEY_ID:'TEST_ONLY',R2_SECRET_ACCESS_KEY:'TEST_ONLY',R2_BUCKET_NAME:'test-only',R2_ENDPOINT:'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'});S3Client.prototype.send=async()=>{throw Error('External transport forbidden');};require('@nestjs/common').Logger.overrideLogger(false);
 let app;try{
  const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js'),{catalogCohort}=await import('../../dist/reports/admin-report-queries.js');app=await createApp();await app.listen(0,'127.0.0.1');const base=(await app.getUrl())+'/api/v1',db=app.get(PrismaService).client,{bookingFixture}=require('./booking-fixture.cjs');
  const legacy=await bookingFixture(db,0),wardOnly=await bookingFixture(db,0),dual=await bookingFixture(db,0),province=await db.province.findUnique({where:{code:'HCM'}}),ward=await db.ward.create({data:{provinceId:province.id,name:'TEST ONLY ward '+randomUUID(),code:randomUUID()}});
  await db.branch.update({where:{id:wardOnly.branch.id},data:{districtId:null,wardId:ward.id}});await db.branch.update({where:{id:dual.branch.id},data:{wardId:ward.id}});
  const get=async(path,status=200)=>{const r=await fetch(base+path);const body=await r.json();assert.equal(r.status,status,JSON.stringify(body));return body;};
  await t.test('ward-only and dual branches appear once in actual ward service/business filters; legacy district still works',async()=>{
   const services=await get('/services?wardId='+ward.id+'&limit=100');assert.equal(services.total,2);assert.deepEqual(new Set(services.items.map(s=>s.id)),new Set([wardOnly.service.id,dual.service.id]));
   const businesses=await get('/business?wardId='+ward.id+'&limit=100');assert.equal(businesses.total,2);assert.deepEqual(new Set(businesses.items.map(b=>b.id)),new Set([wardOnly.business.id,dual.business.id]));
   const old=await get('/services?districtId='+legacy.branch.districtId);assert.equal(old.total,1);assert.equal(old.items[0].id,legacy.service.id);
   const current=await get('/branches/'+wardOnly.branch.id);assert.equal(current.district,null);assert.equal(current.ward.id,ward.id);const both=await get('/branches/'+dual.branch.id);assert.equal(both.district.id,dual.branch.districtId);assert.equal(both.ward.id,ward.id);
   assert.equal((await get('/services?wardId='+randomUUID())).total,0);assert.equal((await get('/services?districtId='+legacy.branch.districtId+'&wardId='+ward.id)).total,0);await get('/services?wardId=bad',400);await get('/business?wardId=bad',400);await get('/locations/wards?provinceId=bad',400);
   const lookup=await get('/locations/wards?provinceId='+province.id+'&search='+encodeURIComponent(ward.name));assert.equal(lookup.total,1);assert.equal(lookup.items[0].id,ward.id);
  });
  await t.test('report cohort includes ward-only HCM services once while dual-reference locations do not multiply rows',async()=>{
   for(const f of [legacy,wardOnly,dual]){const rows=await db.$queryRaw(catalogCohort({businessId:f.business.id}));assert.equal(rows.length,1);assert.equal(rows[0].service_id,f.service.id);}
  });
  await t.test('actual Mobile catalog/search decode ward-only API rows and preserve wardId without forging districtId',async()=>{
   const {load}=require('../mobile/source-harness.cjs'),mocks={'../config/api':{API_BASE_URL:base}},requests=[];
   const {catalogApi}=load('src/api/catalog.ts',{mocks,globals:{fetch:(url,init)=>{assert.equal(new URL(url).origin,new URL(base).origin);requests.push(new URL(url));return fetch(url,init);}}});const branch=await catalogApi.branch(wardOnly.branch.id);assert.equal(branch.district,null);assert.equal(branch.ward.id,ward.id);assert.equal((await catalogApi.services({wardId:ward.id,limit:100})).total,2);
   const {catalogSearchApi}=load('src/api/catalogSearch.ts',{mocks,globals:{fetch:(url,init)=>{assert.equal(new URL(url).origin,new URL(base).origin);return fetch(url,init);}}});const search=await catalogSearchApi.search({wardId:ward.id,limit:100});assert.equal(search.items.length,2);assert.equal(search.items.find(s=>s.id===wardOnly.service.id).districtId,null);assert.equal(search.items.find(s=>s.id===wardOnly.service.id).wardId,ward.id);assert.equal(requests.at(-1).searchParams.has('districtId'),false);
  });
  await t.test('public ward discovery respects suspended branch, inactive service, deleted category and outside-HCM location',async()=>{
   for(const [model,id,data,reset]of [['branch',wardOnly.branch.id,{status:'SUSPENDED'},{status:'APPROVED'}],['service',wardOnly.service.id,{isBookable:false},{isBookable:true}],['serviceCategory',wardOnly.service.categoryId,{deletedAt:new Date()},{deletedAt:null}]]){await db[model].update({where:{id},data});assert.equal((await get('/services?wardId='+ward.id)).total,1);await db[model].update({where:{id},data:reset});}
   const other=await db.province.create({data:{code:'TEST_'+randomUUID(),name:'TEST ONLY outside'}}),outside=await db.ward.create({data:{provinceId:other.id,code:randomUUID(),name:'TEST ONLY outside ward'}});await db.branch.update({where:{id:wardOnly.branch.id},data:{wardId:outside.id}});assert.equal((await get('/services?wardId='+outside.id)).total,0);assert.equal((await db.$queryRaw(catalogCohort({businessId:wardOnly.business.id}))).length,0);
  });
 }finally{S3Client.prototype.send=original;if(app)await app.close();await sql.end();}
});
