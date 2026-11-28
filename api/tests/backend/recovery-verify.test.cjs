const {test}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID,createHmac,createHash}=require('node:crypto');

test('email-code verification gates a one-use reset credential without changing the password or sessions',async()=>{
 await require('./isolated-db.cjs').isolatedDatabase();
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');
 const app=await createApp();app.useLogger(false);
 try{
  await app.listen(0,'127.0.0.1');const db=app.get(PrismaService).client,base=(await app.getUrl())+'/api/v1/auth';
  const post=(path,body)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const user=await db.user.create({data:{email:randomUUID()+'@example.invalid',fullName:'Recovery fixture',passwordHash:'original-fixture-hash'}});
  const session=await db.userSession.create({data:{userId:user.id,refreshTokenHash:randomUUID(),expiresAt:new Date(Date.now()+600000)}});
  const code='123456';
  async function challenge(overrides={}){
   const id=randomUUID(),hash=value=>createHmac('sha256',process.env.JWT_REFRESH_SECRET).update('recovery:v1:'+value).digest('hex');
   return db.passwordResetCode.create({data:{id,userId:user.id,emailHash:hash('email:'+user.email),codeHash:hash(id+':'+code),expiresAt:new Date(Date.now()+600000),...overrides}});
  }
  const first=await challenge();
  assert.equal((await post('/forgot-password/code/verify',{requestId:first.id,code:'000000'})).status,400);
  assert.equal((await db.passwordResetCode.findUniqueOrThrow({where:{id:first.id}})).attempts,1);
  const race=await Promise.all([post('/forgot-password/code/verify',{requestId:first.id,code}),post('/forgot-password/code/verify',{requestId:first.id,code})]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,400]);
  const verified=await race.find(r=>r.status===200).json();assert.match(verified.token,/^[a-f0-9]{64}$/);
  assert.ok(verified.expiresIn>0&&verified.expiresIn<=600);
  assert.equal((await db.user.findUniqueOrThrow({where:{id:user.id}})).passwordHash,user.passwordHash);
  assert.equal((await db.userSession.findUniqueOrThrow({where:{id:session.id}})).revokedAt,null);
  const stored=await db.accountToken.findUniqueOrThrow({where:{tokenHash:createHash('sha256').update(verified.token).digest('hex')}});
  assert.equal(+stored.expiresAt,+first.expiresAt);
  assert.equal((await post('/reset-password',{token:verified.token,newPassword:'short'})).status,400);
  const reset=await Promise.all([post('/reset-password',{token:verified.token,newPassword:'New fixture password 123!'}),post('/reset-password',{token:verified.token,newPassword:'New fixture password 123!'})]);
  assert.deepEqual(reset.map(r=>r.status).sort(),[200,400]);
  assert.ok((await db.userSession.findUniqueOrThrow({where:{id:session.id}})).revokedAt);
  assert.equal(await db.auditLog.count({where:{actorId:user.id,action:'AUTH_PASSWORD_RESET'}}),1);
  const expired=await challenge({expiresAt:new Date(Date.now()-1000)});
  assert.equal((await post('/forgot-password/code/verify',{requestId:expired.id,code})).status,400);
  const limited=await challenge({attempts:4});
  assert.equal((await post('/forgot-password/code/verify',{requestId:limited.id,code:'000000'})).status,400);
  assert.equal((await post('/forgot-password/code/verify',{requestId:limited.id,code})).status,400);
  const unknown=await challenge({userId:null});
  assert.equal((await post('/forgot-password/code/verify',{requestId:unknown.id,code})).status,400);
  const expiring=await challenge();
  const grant=await (await post('/forgot-password/code/verify',{requestId:expiring.id,code})).json();
  await db.accountToken.update({where:{tokenHash:createHash('sha256').update(grant.token).digest('hex')},data:{expiresAt:new Date(Date.now()-1000)}});
  assert.equal((await post('/reset-password',{token:grant.token,newPassword:'Another fixture password 123!'})).status,400);
  // Existing mobile clients retain their combined code/reset endpoint.
  const legacy=await challenge();
  assert.equal((await post('/reset-password/code',{requestId:legacy.id,code,newPassword:'Legacy fixture password 123!'})).status,200);
 }finally{await app.close();}
});
