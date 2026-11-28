const {test}=require('node:test'),assert=require('node:assert/strict');
const {apiConfig,environment,payload,sign}=require('./sepay-webhook-fixture.cjs');
test('Retired SePay endpoint preserves historical inbox records across application restarts',{skip:!process.env.TEST_DATABASE_URL,timeout:45000},async t=>{
 await require('./isolated-db.cjs').isolatedDatabase();require('@nestjs/common').Logger.overrideLogger(false);const env=apiConfig(),restore=environment(env);t.after(restore);
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js'),{sepayConfiguration,parseSePayTransaction}=await import('../../dist/payments/sepay-webhook.validation.js');
 const app=await createApp();t.after(()=>app.close());await app.listen(0,'127.0.0.1');const db=app.get(PrismaService).client;
 const body=Buffer.from(JSON.stringify(payload()));const receipt=await db.sePayWebhookEvent.create({data:parseSePayTransaction(body,sepayConfiguration(env))});
 const saved=await db.sePayWebhookEvent.findUniqueOrThrow({where:{id:receipt.id}});
 const second=await createApp();try{await second.listen(0,'127.0.0.1');const r=await fetch(await second.getUrl()+'/api/v1/payments/sepay/webhook',{method:'POST',body,headers:sign(body,env.SEPAY_WEBHOOK_SECRET)});assert.equal(r.status,410);}finally{await second.close();}
 assert.deepEqual(await db.sePayWebhookEvent.findUniqueOrThrow({where:{id:receipt.id}}),saved);assert.equal(await db.sePayWebhookEvent.count(),1);assert.equal(await db.walletTransfer.count(),0);
});
