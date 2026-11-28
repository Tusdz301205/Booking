const {test}=require('node:test'),assert=require('node:assert/strict');
const {apiConfig,environment,payload,sign}=require('./sepay-webhook-fixture.cjs');
test('Retired HTTP receipt-only endpoint returns 410 without persistence or secret disclosure',async t=>{
 require('@nestjs/common').Logger.overrideLogger(false);const env=apiConfig(),restore=environment(env);t.after(restore);
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');
 const app=await createApp();t.after(()=>app.close());Object.defineProperty(app.get(PrismaService),'client',{get(){throw Error('Retired endpoint must not access persistence');}});await app.listen(0,'127.0.0.1');
 const body=Buffer.from(JSON.stringify(payload())),url=await app.getUrl()+'/api/v1/payments/sepay/webhook';
 for(const headers of [{'content-type':'application/json'},sign(body,env.SEPAY_WEBHOOK_SECRET)]){
  const response=await fetch(url,{method:'POST',body,headers});assert.equal(response.status,410);assert.equal(response.headers.get('cache-control'),'no-store');assert.ok(!(await response.text()).includes(env.SEPAY_WEBHOOK_SECRET));
 }
});
