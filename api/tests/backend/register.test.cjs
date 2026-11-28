const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,scryptSync}=require('node:crypto');
test('HTTP Customer registration validates input and persists only Customer atomically',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;
 const {createApp}=await import('../../dist/main.js');const {PrismaService}=await import('../../dist/prisma/prisma.service.js');
 const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const post=data=>fetch(base+'/api/v1/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const email=randomUUID()+'@example.invalid',valid={email,password:'TEST ONLY password 12345',fullName:'TEST ONLY Customer'};
  const invalidCases=[...([{role:'PLATFORM_ADMIN'},{customerId:randomUUID()},{isActive:true}].map(extra=>({...valid,...extra}))),{...valid,email:'bad'},{...valid,password:'short'},{...valid,fullName:' '},{...valid,email:5}];
  // Each unrelated validation assertion has its own real application/storage.
  // Rate-limit behavior is tested separately against one persistent instance.
  for(const invalid of invalidCases){const isolated=await createApp();try{await isolated.listen(0,'127.0.0.1');const response=await fetch((await isolated.getUrl())+'/api/v1/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(invalid)});assert.equal(response.status,400);}finally{await isolated.close();}}
  assert.equal(await db.user.count({where:{email}}),0);
  const result=await post({...valid,email:' '+email.toUpperCase()+' '});assert.equal(result.status,201);const body=await result.json();
  assert.deepEqual(Object.keys(body.user).sort(),['email','fullName','id']);assert.equal(body.user.email,email);assert.ok(body.customerId);
  const stored=await db.user.findUniqueOrThrow({where:{email}});assert.notEqual(stored.passwordHash,valid.password);
  const [kind,n,r,p,salt,hash]=stored.passwordHash.split('$');assert.equal(kind,'scrypt');assert.equal(scryptSync(valid.password,salt,64,{N:+n,r:+r,p:+p,maxmem:64*1024*1024}).toString('hex'),hash);
  const profile=await db.customerProfile.findUniqueOrThrow({where:{userId:stored.id}});assert.equal(profile.id,body.customerId);
  const grants=await db.userRole.findMany({where:{userId:stored.id},include:{role:true}});assert.equal(grants.length,1);assert.equal(grants[0].role.code,'CUSTOMER');assert.equal(grants[0].businessId,null);assert.equal(grants[0].branchId,null);
  const raceEmail=randomUUID()+'@example.invalid';const race=await Promise.all([post({...valid,email:raceEmail}),post({...valid,email:raceEmail})]);assert.deepEqual(race.map(x=>x.status).sort(),[201,409]);
  const winner=await db.user.findUniqueOrThrow({where:{email:raceEmail}});assert.equal(await db.customerProfile.count({where:{userId:winner.id}}),1);assert.equal(await db.userRole.count({where:{userId:winner.id}}),1);
 }finally{await app.close();}
});
