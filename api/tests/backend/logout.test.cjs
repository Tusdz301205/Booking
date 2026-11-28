const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
test('HTTP logout revokes only the authenticated session and stays idempotent',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const post=(path,data,headers={})=>fetch(base+'/api/v1/auth/'+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(data)});
  const email=randomUUID()+'@example.invalid',password='TEST ONLY logout password';assert.equal((await post('register',{email,password,fullName:'TEST ONLY logout'})).status,201);
  const login=async()=>{const r=await post('login',{email,password,refreshTokenTransport:'BODY'});assert.equal(r.status,200);return r.json();};
  const one=await login(),two=await login();const result=await post('logout',{}, {cookie:'bb_refresh='+encodeURIComponent(one.refreshToken)});assert.equal(result.status,200);assert.deepEqual(await result.json(),{success:true});assert.match(result.headers.get('set-cookie'),/Max-Age=0/);
  assert.ok((await db.userSession.findUniqueOrThrow({where:{id:one.sessionId}})).revokedAt);assert.equal((await db.userSession.findUniqueOrThrow({where:{id:two.sessionId}})).revokedAt,null);
  assert.equal((await post('refresh',{refreshToken:one.refreshToken})).status,401);assert.equal((await post('refresh',{refreshToken:two.refreshToken})).status,200);
  assert.equal((await post('logout',{refreshToken:one.refreshToken})).status,200);assert.equal(await db.auditLog.count({where:{action:'AUTH_LOGOUT',entityId:one.sessionId}}),1);
  assert.equal((await post('logout',{refreshToken:two.refreshToken.slice(0,-8)+'12345678'})).status,401);assert.equal((await db.userSession.findUniqueOrThrow({where:{id:two.sessionId}})).revokedAt,null);
 }finally{await app.close();}
});
