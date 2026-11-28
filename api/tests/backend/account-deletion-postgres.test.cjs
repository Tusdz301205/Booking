const {test}=require('node:test'),assert=require('node:assert/strict');
const {bookingFixture}=require('./booking-fixture.cjs');
test('Account deletion requests require reauthentication, stay actor scoped and are cancellable without erasing money or users', {timeout:45000}, async()=>{
 await require('./isolated-db.cjs').isolatedDatabase();
 Object.assign(process.env,{R2_ACCOUNT_ID:'0123456789abcdef0123456789abcdef',R2_ACCESS_KEY_ID:'TEST_ONLY',R2_SECRET_ACCESS_KEY:'TEST_ONLY',R2_BUCKET_NAME:'test-only',R2_ENDPOINT:'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'});
 require('@nestjs/common').Logger.overrideLogger(false);
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js'),{hashPassword}=await import('../../dist/auth/auth.service.js');
 const app=await createApp();
 try {
  await app.listen(0,'127.0.0.1');
  const db=app.get(PrismaService).client,base=await app.getUrl(),f=await bookingFixture(db,0),one=await f.account('CUSTOMER'),two=await f.account('CUSTOMER'),admin=await f.account('PLATFORM_ADMIN');
  await db.user.update({where:{id:one.user.id},data:{passwordHash:await hashPassword('TEST-only-Passphrase-2026!')}});
  const call=async(token,route='',method='GET',body)=>{const r=await fetch(base+'/api/v1'+(route.startsWith('/admin')?route:'/users/me/deletion-request'+route),{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};};
  assert.equal((await call(null)).status,401);
  assert.equal((await call(one.token,'','POST',{currentPassword:'wrong'})).status,400);
  assert.equal(await db.auditLog.count({where:{action:'ACCOUNT_DELETION_REQUESTED'}}),0);
  assert.equal((await call(one.token,'','POST',{currentPassword:'TEST-only-Passphrase-2026!',userId:two.user.id})).status,400);
  const beforeUsers=await db.user.count(),beforeWallets=await db.wallet.count();
  const first=await call(one.token,'','POST',{currentPassword:'TEST-only-Passphrase-2026!'});assert.equal(first.status,200,JSON.stringify(first.body));assert.equal(first.body.status,'PENDING_REVIEW');
  const repeat=await call(one.token,'','POST',{currentPassword:'TEST-only-Passphrase-2026!'});assert.equal(repeat.body.id,first.body.id);
  assert.equal(await db.auditLog.count({where:{actorId:one.user.id,action:'ACCOUNT_DELETION_REQUESTED'}}),1);
  assert.equal((await call(one.token)).body.request.id,first.body.id);assert.equal((await call(two.token)).body.request,null);
  assert.equal((await call(two.token,'/cancel','POST',{})).status,400);
  assert.equal((await call(one.token,'/admin/account-deletion-requests')).status,403);
  const queue=await call(admin.token,'/admin/account-deletion-requests');assert.equal(queue.status,200,JSON.stringify(queue.body));assert.equal(queue.body.length,1);assert.equal(queue.body[0].userId,one.user.id);
  assert.equal((await call(one.token,'/cancel','POST',{})).body.status,'CANCELLED');assert.equal((await call(one.token,'/cancel','POST',{})).body.status,'CANCELLED');
  assert.equal(await db.auditLog.count({where:{actorId:one.user.id,action:'ACCOUNT_DELETION_CANCELLED'}}),1);
  assert.equal((await call(admin.token,'/admin/account-deletion-requests')).body.length,0);
  assert.equal(await db.user.count(),beforeUsers);assert.equal(await db.wallet.count(),beforeWallets);
  assert.equal((await call(one.token,'','POST',{currentPassword:'wrong'})).status,400);
  assert.equal((await call(one.token,'','POST',{currentPassword:'wrong'})).status,429,'Reauthentication attempts are limited at the actual HTTP boundary');
  await db.userSession.update({where:{id:one.session.id},data:{revokedAt:new Date()}});assert.equal((await call(one.token)).status,401);
 } finally {await app.close();}
});
