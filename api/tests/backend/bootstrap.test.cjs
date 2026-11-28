const {test}=require('node:test');
const assert=require('node:assert/strict');
test('real Nest HTTP bootstrap exposes prefixed health and security headers',async()=>{
 const {createApp}=await import('../../dist/main.js');
 const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl();
  const result=await fetch(base+'/api/v1/health');assert.equal(result.status,200);assert.deepEqual(await result.json(),{status:'ok'});
  assert.equal(result.headers.get('x-content-type-options'),'nosniff');
  for(const route of ['/health','/api/v1/payments','/api/v1/staff/login'])assert.equal((await fetch(base+route)).status,404);
 }finally{await app.close();}
});
test('generated frozen Prisma client loads as a real runtime module',async()=>{
 const {PrismaClient}=await import('../../dist/generated/prisma/client.js');
 assert.equal(typeof PrismaClient,'function');
});
