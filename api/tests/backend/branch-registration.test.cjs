const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const {legalEvidence}=require('./db-fixtures.cjs');

test('branch registration saves ward details and lets Admin inspect the submitted PDF',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;
 process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 const {createApp}=await import('../../dist/main.js');const {PrismaService}=await import('../../dist/prisma/prisma.service.js');const {TokenService}=await import('../../dist/auth/token.service.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const call=(method,path,data,token)=>fetch(base+'/api/v1/'+path,{method,headers:{...(data?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const province=await call('GET','locations/provinces?limit=100');assert.equal(province.status,200);const p=(await province.json()).items.find(item=>item.code==='HCM');assert.ok(p);
  const wardList=await call('GET','locations/wards?provinceId='+p.id+'&limit=100');assert.equal(wardList.status,200,await wardList.clone().text());const listing=await wardList.json();assert.equal(listing.total,168);const ward=listing.items[0];
  const email=randomUUID()+'@example.invalid',password='TEST ONLY branch registration';assert.equal((await call('POST','auth/register',{email,password,fullName:'TEST ONLY Owner',accountType:'BUSINESS_OWNER'})).status,201);const login=await call('POST','auth/login',{email,password}),owner=await login.json();
  const input={name:'TEST ONLY branch registration',contactPhone:'0901234567',description:'TEST ONLY description',wardId:ward.id,address:'123 TEST ONLY street',registrationType:'BUSINESS_LOCATION'};
  const business=await(await call('POST','business',{name:'TEST ONLY business registration'},owner.accessToken)).json();
  const blocked=await call('POST','branches/business/'+business.id,input,owner.accessToken);assert.equal(blocked.status,409);
  await db.business.update({where:{id:business.id},data:{status:'APPROVED'}});
  const created=await call('POST','branches/business/'+business.id,input,owner.accessToken);assert.equal(created.status,201);const branch=await created.json();assert.equal(branch.ward.name,ward.name);assert.equal(branch.registrationType,input.registrationType);
  const submitPath='branches/'+branch.id+'/submit';assert.equal((await call('POST',submitPath,{confirmed:false},owner.accessToken)).status,400);assert.equal((await call('POST',submitPath,{confirmed:true},owner.accessToken)).status,409);
  const document=await legalEvidence(db,'Branch',branch,owner.user.id);await db.branchDocument.update({where:{id:document.id},data:{documentType:'BUSINESS_LICENSE'}});assert.equal((await call('POST',submitPath,{confirmed:true},owner.accessToken)).status,409);await db.branchDocument.update({where:{id:document.id},data:{documentType:'BRANCH_REGISTRATION'}});const submitted=await call('POST',submitPath,{confirmed:true},owner.accessToken);assert.equal(submitted.status,201);assert.equal((await submitted.json()).status,'PENDING');
  const admin=await db.user.create({data:{email:randomUUID()+'@example.invalid',fullName:'TEST ONLY Admin',passwordHash:'TEST-ONLY-NOT-A-LOGIN'}}),role=await db.role.upsert({where:{code:'PLATFORM_ADMIN'},update:{},create:{code:'PLATFORM_ADMIN',name:'TEST ONLY Admin'}});await db.userRole.create({data:{userId:admin.id,roleId:role.id}});const session=await db.userSession.create({data:{userId:admin.id,refreshTokenHash:randomUUID(),expiresAt:new Date(Date.now()+3600000)}}),token=new TokenService().signAccess(admin.id,session.id);
  const response=await call('GET','admin/approvals/branches/'+branch.id,null,token);assert.equal(response.status,200);const detail=await response.json();for(const field of ['name','contactPhone','description','address','registrationType','wardId'])assert.equal(detail[field],branch[field]);assert.equal(detail.ward.province.id,p.id);assert.equal(detail.documents[0].mediaId,document.mediaId);
 }finally{await app.close();}
});
