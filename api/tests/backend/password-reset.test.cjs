const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes,createHash}=require('node:crypto');
const {smtpFixture}=require('./smtp-fixture.cjs');
test('actual SMTP/HTTP reset consumes token once and revokes sessions atomically',async()=>{
 const smtp=await smtpFixture();process.env.NODE_ENV='test';process.env.SMTP_HOST='127.0.0.1';process.env.SMTP_PORT=String(smtp.port);process.env.SMTP_FROM='test-only@example.invalid';process.env.PASSWORD_RESET_URL='https://test-only.invalid/reset';
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const post=(path,data)=>fetch(base+'/api/v1/auth/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const email=randomUUID()+'@example.invalid',password='TEST ONLY old password';assert.equal((await post('register',{email,password,fullName:'TEST ONLY reset'})).status,201);
  const login=await post('login',{email,password,refreshTokenTransport:'BODY'});assert.equal(login.status,200);const session=await login.json();
  const unknown=await post('forgot-password',{email:randomUUID()+'@example.invalid'}),known=await post('forgot-password',{email});assert.equal(unknown.status,202);assert.equal(known.status,202);assert.deepEqual(await known.json(),await unknown.json());
  const token=await smtp.nextToken(),stored=await db.accountToken.findUniqueOrThrow({where:{tokenHash:createHash('sha256').update(token).digest('hex')}});assert.equal(stored.consumedAt,null);assert.notEqual(stored.tokenHash,token);
  assert.equal((await post('reset-password',{token,newPassword:'short'})).status,400);assert.equal((await db.accountToken.findUniqueOrThrow({where:{id:stored.id}})).consumedAt,null);
  const nextPassword='TEST ONLY new password';const race=await Promise.all([post('reset-password',{token,newPassword:nextPassword}),post('reset-password',{token,newPassword:nextPassword})]);assert.deepEqual(race.map(x=>x.status).sort(),[200,400]);
  assert.ok((await db.accountToken.findUniqueOrThrow({where:{id:stored.id}})).consumedAt);assert.ok((await db.userSession.findUniqueOrThrow({where:{id:session.sessionId}})).revokedAt);
  assert.equal((await post('login',{email,password})).status,401);assert.equal((await post('login',{email,password:nextPassword})).status,200);assert.equal((await post('refresh',{refreshToken:session.refreshToken})).status,401);
  assert.equal((await post('forgot-password',{email})).status,202);const expired=await smtp.nextToken(1);await db.accountToken.update({where:{tokenHash:createHash('sha256').update(expired).digest('hex')},data:{expiresAt:new Date(Date.now()-1000)}});assert.equal((await post('reset-password',{token:expired,newPassword:'TEST ONLY another password'})).status,400);
 }finally{await app.close();await smtp.close();}
});
