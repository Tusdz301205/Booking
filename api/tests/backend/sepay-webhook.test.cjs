const {test}=require('node:test'),assert=require('node:assert/strict'),{config,payload,sign,environment,memoryInbox}=require('./sepay-webhook-fixture.cjs');
const validation=import('../../dist/payments/sepay-webhook.validation.js'),service=import('../../dist/payments/sepay-webhook.service.js');
const status=expected=>e=>e.getStatus()===expected;

test('SePay configuration fails closed without an explicit complete environment',async()=>{
 const {sepayConfiguration}=await validation,env=config();assert.equal(sepayConfiguration(env).environment,'test');assert.equal(sepayConfiguration({...env,SEPAY_ENVIRONMENT:'live'}).environment,'live');
 for(const key of Object.keys(env)){const missing={...env};delete missing[key];assert.throws(()=>sepayConfiguration(missing),status(503));}
 for(const patch of [{SEPAY_WEBHOOK_ENABLED:'false'},{SEPAY_WEBHOOK_ENABLED:'TRUE'},{SEPAY_ENVIRONMENT:'production'},{SEPAY_WEBHOOK_SECRET:'short'},{SEPAY_WEBHOOK_SECRET:' '+env.SEPAY_WEBHOOK_SECRET},{SEPAY_WEBHOOK_ACCOUNT_NUMBER:'account/other'},{SEPAY_WEBHOOK_BANK_GATEWAY:'\n'}])assert.throws(()=>sepayConfiguration({...env,...patch}),status(503));
});
test('SePay HMAC verifies exact raw bytes with Vietnamese text, whitespace and reordered keys',async()=>{
 const {sepayConfiguration,verifySePaySignature}=await validation,c=sepayConfiguration(config()),raw=Buffer.from(JSON.stringify(payload(),null,2));assert.equal(verifySePaySignature(raw,sign(raw,c.secret),c),raw);
 const reconstructed=Buffer.from(JSON.stringify(JSON.parse(raw)));assert.throws(()=>verifySePaySignature(reconstructed,sign(raw,c.secret),c),status(401));
 const changed=Buffer.from(raw);changed[changed.indexOf('150000')]=0x32;assert.throws(()=>verifySePaySignature(changed,sign(raw,c.secret),c),status(401));
});
test('SePay signature rejects absent, malformed, repeated, wrong-secret, stale and future headers',async()=>{
 const {sepayConfiguration,verifySePaySignature}=await validation,c=sepayConfiguration(config()),raw=Buffer.from(JSON.stringify(payload())),headers=sign(raw,c.secret),now=Math.floor(Date.now()/1000);
 for(const h of [{'content-type':'application/json'},{...headers,'x-sepay-signature':'sha256=bad'},{...headers,'x-sepay-signature':[headers['x-sepay-signature']]},{...headers,'x-sepay-timestamp':['123']},sign(raw,'WRONG-TEST-ONLY-SECRET'),sign(raw,c.secret,String(now-301)),sign(raw,c.secret,String(now+301)),{...headers,'x-sepay-timestamp':'0000000000'}])assert.throws(()=>verifySePaySignature(raw,h,c),status(401));
 assert.throws(()=>verifySePaySignature(undefined,headers,c),status(401));
});
test('SePay only accepts bounded uncompressed JSON regardless of valid credentials',async()=>{
 const {sepayConfiguration,verifySePaySignature,SEPAY_BODY_LIMIT}=await validation,c=sepayConfiguration(config()),raw=Buffer.from('{}'),h=sign(raw,c.secret);
 for(const patch of [{'content-type':'text/plain'},{'content-type':'application/jsonp'},{'content-type':['application/json']},{'content-encoding':'gzip'}])assert.throws(()=>verifySePaySignature(raw,{...h,...patch},c),status(415));
 assert.throws(()=>verifySePaySignature(Buffer.alloc(SEPAY_BODY_LIMIT+1),h,c),status(413));
});
test('SePay payload preserves VND precision, account leading zeroes and Vietnamese transaction timezone',async()=>{
 const {sepayConfiguration,parseSePayTransaction}=await validation,c=sepayConfiguration(config()),p=payload({transferAmount:Number.MAX_SAFE_INTEGER});const row=parseSePayTransaction(Buffer.from(JSON.stringify(p)),c);
 assert.equal(row.amountVnd,BigInt(Number.MAX_SAFE_INTEGER));assert.equal(row.accountNumber,'0000000001');assert.equal(row.transactionAt.toISOString(),'2026-10-30T03:15:20.000Z');assert.equal(row.status,'REVIEW_REQUIRED');assert.equal(row.description,p.description);assert.match(row.fingerprint,/^[0-9a-f]{64}$/);
 assert.equal(parseSePayTransaction(Buffer.from(JSON.stringify(payload({transferType:'out'}))),c).status,'IGNORED_OUTGOING');
});
test('SePay rejects malformed transactions, precision loss, impossible dates and wrong receiving scope',async()=>{
 const {sepayConfiguration,parseSePayTransaction}=await validation,c=sepayConfiguration(config());
 for(const p of [[],null,'string',payload({id:0}),payload({id:'123'}),payload({id:Number.MAX_SAFE_INTEGER+1}),payload({transferAmount:0}),payload({transferAmount:-1}),payload({transferAmount:1.1}),payload({transferAmount:Number.MAX_SAFE_INTEGER+1}),payload({transferAmount:'150000'}),payload({gateway:'BIDV'}),payload({accountNumber:'0000000002'}),payload({accountNumber:1}),payload({transferType:'credit'}),payload({transactionDate:'2026-02-30 10:00:00'}),payload({transactionDate:'2026-10-30 24:00:00'}),payload({transactionDate:'2026-10-30T10:00:00Z'}),payload({content:'x'.repeat(2001)}),payload({referenceCode:'\0'}),payload({code:{key:'value'}})])assert.throws(()=>parseSePayTransaction(Buffer.from(JSON.stringify(p)),c),status(400));
 assert.throws(()=>parseSePayTransaction(Buffer.from('{'),c),status(400));assert.throws(()=>parseSePayTransaction(Buffer.from([0xff]),c),status(400));
});
test('SePay duplicate fingerprint is semantic, not raw serialization or transient bank balance',async()=>{
 const {sepayConfiguration,parseSePayTransaction}=await validation,c=sepayConfiguration(config()),p=payload(),a=parseSePayTransaction(Buffer.from(JSON.stringify(p)),c),b=parseSePayTransaction(Buffer.from(JSON.stringify({...p,description:'Other provider formatting',accumulated:999999,providerExtra:'accepted'},null,2)),c);
 assert.equal(a.fingerprint,b.fingerprint);assert.notEqual(a.payloadSha256,b.payloadSha256);
 for(const patch of [{transferAmount:150001},{content:'OTHER'},{referenceCode:'OTHER'},{transferType:'out'},{transactionDate:'2026-10-30 10:16:20'}])assert.notEqual(a.fingerprint,parseSePayTransaction(Buffer.from(JSON.stringify(payload(patch))),c).fingerprint);
});
test('Retired receipt-only inbox refuses requests without touching persistence',async()=>{
 const s=new (await service).SePayWebhookService({get client(){throw Error('Persistence must not be reached');}});
 await assert.rejects(s.receive(Buffer.from('{}'),{}),status(410));
});
