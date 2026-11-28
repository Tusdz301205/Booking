const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
test('real HTTP refresh rotates once, denies tamper and revokes family on authenticated reuse',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;
 process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const post=(path,data,headers={})=>fetch(base+'/api/v1/auth/'+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(data)});
  const email=randomUUID()+'@example.invalid',password='TEST ONLY refresh password';assert.equal((await post('register',{email,password,fullName:'TEST ONLY refresh'})).status,201);
  const login=async()=>{const result=await post('login',{email,password,refreshTokenTransport:'BODY'});assert.equal(result.status,200);return result.json();};
  const first=await login(),refresh=token=>post('refresh',{refreshToken:token,refreshTokenTransport:'BODY'});
  assert.equal((await refresh(first.refreshToken.slice(0,-7)+'1234567')).status,401);assert.equal((await db.userSession.findUniqueOrThrow({where:{id:first.sessionId}})).revokedAt,null);
  const rotation=await refresh(first.refreshToken);assert.equal(rotation.status,200);const second=await rotation.json();assert.notEqual(second.refreshToken,first.refreshToken);assert.equal(second.sessionId,first.sessionId);
  assert.equal((await db.userSession.findUniqueOrThrow({where:{id:first.sessionId}})).rotationVersion,1);
  assert.equal((await refresh(first.refreshToken)).status,401);assert.ok((await db.userSession.findUniqueOrThrow({where:{id:first.sessionId}})).revokedAt);assert.equal((await refresh(second.refreshToken)).status,401);
  assert.equal(await db.auditLog.count({where:{action:'AUTH_REFRESH_REUSE',entityId:first.sessionId}}),1);
  const race=await login();const outcomes=await Promise.all([refresh(race.refreshToken),refresh(race.refreshToken)]);assert.deepEqual(outcomes.map(x=>x.status).sort(),[200,401]);const state=await db.userSession.findUniqueOrThrow({where:{id:race.sessionId}});assert.equal(state.rotationVersion,1);assert.ok(state.revokedAt);
  const cookie=await login();const viaCookie=await post('refresh',{}, {cookie:'bb_refresh='+encodeURIComponent(cookie.refreshToken)});assert.equal(viaCookie.status,200);assert.equal((await viaCookie.json()).refreshToken,undefined);assert.match(viaCookie.headers.get('set-cookie'),/HttpOnly/);
  const expired=await login();await db.userSession.update({where:{id:expired.sessionId},data:{expiresAt:new Date(Date.now()-1000)}});assert.equal((await refresh(expired.refreshToken)).status,401);
 }finally{await app.close();}
});
