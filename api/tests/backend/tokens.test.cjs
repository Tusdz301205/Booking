const {test}=require('node:test'),assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
test('access crypto fails closed on config and rejects tamper, expiry and wrong authority',async()=>{
 const {TokenService}=await import('../../dist/auth/token.service.js');
 const {JwtService}=require('@nestjs/jwt');const previous=process.env.JWT_ACCESS_SECRET;const service=new TokenService();
 try{
  delete process.env.JWT_ACCESS_SECRET;assert.throws(()=>service.signAccess('user','session'),/requires at least/);
  const secret=randomBytes(48).toString('hex');process.env.JWT_ACCESS_SECRET=secret;
  const token=service.signAccess('user','session');assert.deepEqual(service.verifyAccess(token),{sub:'user',sid:'session'});
  assert.throws(()=>service.verifyAccess(token.slice(0,-8)+'12345678'));
  const jwt=new JwtService({secret});
  for(const options of [{issuer:'other',audience:'beautybook-clients'},{issuer:'beautybook-mvp48',audience:'other'},{issuer:'beautybook-mvp48',audience:'beautybook-clients',expiresIn:-1}])assert.throws(()=>service.verifyAccess(jwt.sign({sub:'user',sid:'session'},options)));
  process.env.JWT_REFRESH_SECRET=randomBytes(48).toString('hex');
  const sid=require('node:crypto').randomUUID(),refresh=service.newRefresh(sid,0);assert.notEqual(refresh.hash,refresh.token);assert.equal(service.refreshHash(refresh.token),refresh.hash);assert.notEqual(service.newRefresh(sid,0).hash,refresh.hash);
  assert.deepEqual(service.parseRefresh(refresh.token),{sessionId:sid,version:0});assert.equal(service.parseRefresh(refresh.token.slice(0,-8)+'12345678'),null);
 }finally{if(previous===undefined)delete process.env.JWT_ACCESS_SECRET;else process.env.JWT_ACCESS_SECRET=previous;}
});
