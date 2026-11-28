const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
test('Owner public onboarding creates own profile without global Owner or Customer grants',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const post=(route,data)=>fetch(base+'/api/v1/auth/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const email=randomUUID()+'@example.invalid',password='TEST ONLY Owner password';const signup=await post('register',{email,password,fullName:'TEST ONLY Owner',accountType:'BUSINESS_OWNER'});assert.equal(signup.status,201);const body=await signup.json();
  assert.ok(body.ownerId);assert.equal(body.onboardingRequired,true);assert.equal(body.customerId,undefined);assert.equal(await db.userRole.count({where:{userId:body.user.id}}),0);assert.equal(await db.customerProfile.count({where:{userId:body.user.id}}),0);
  const login=await post('login',{email,password,workspace:'SALON',refreshTokenTransport:'BODY'});assert.equal(login.status,200);const session=await login.json();assert.equal(session.onboardingRequired,true);assert.deepEqual(session.scopes,[]);
  assert.equal((await post('refresh',{refreshToken:session.refreshToken})).status,200);
  for(const workspace of ['CUSTOMER','PLATFORM'])assert.equal((await post('login',{email,password,workspace})).status,403);
  assert.equal((await post('register',{email:randomUUID()+'@example.invalid',password,fullName:'TEST ONLY invalid',accountType:'PLATFORM_ADMIN'})).status,400);
  await db.business.create({data:{name:'TEST ONLY no expired escape',slug:randomUUID(),ownerId:body.ownerId}});assert.equal((await post('login',{email,password,workspace:'SALON'})).status,403);
 }finally{await app.close();}
});
