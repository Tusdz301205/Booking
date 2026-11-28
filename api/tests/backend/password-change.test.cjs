const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
test('HTTP password change requires live own session/current password and revokes all sessions',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;process.env.JWT_ACCESS_SECRET=randomBytes(48).toString('hex');process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client;
  const post=(path,data,token)=>fetch(base+'/api/v1/auth/'+path,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
  const email=randomUUID()+'@example.invalid',password='TEST ONLY old change';assert.equal((await post('register',{email,password,fullName:'TEST ONLY change'})).status,201);
  const login=async()=>{const r=await post('login',{email,password,refreshTokenTransport:'BODY'});assert.equal(r.status,200);return r.json();};const a=await login(),b=await login(),data={currentPassword:password,newPassword:'TEST ONLY changed password'};
  assert.equal((await post('change-password',data)).status,401);assert.equal((await post('change-password',{...data,currentPassword:'wrong'},a.accessToken)).status,401);assert.equal((await post('change-password',{...data,userId:randomUUID()},a.accessToken)).status,400);
  const race=await Promise.all([post('change-password',data,a.accessToken),post('change-password',data,b.accessToken)]);assert.deepEqual(race.map(x=>x.status).sort(),[200,401]);
  for(const s of [a,b]){assert.ok((await db.userSession.findUniqueOrThrow({where:{id:s.sessionId}})).revokedAt);assert.equal((await post('refresh',{refreshToken:s.refreshToken})).status,401);}
  assert.equal((await post('login',{email,password})).status,401);assert.equal((await post('login',{email,password:data.newPassword})).status,200);
  assert.equal((await post('change-password',{currentPassword:data.newPassword,newPassword:'TEST ONLY another password'},a.accessToken)).status,401);
 }finally{await app.close();}
});
