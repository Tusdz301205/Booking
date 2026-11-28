const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
test('Webhook-only relay preserves raw HMAC bytes and refuses every account/admin path, extra query and bearer token',async t=>{
 const {createWebhookRelay,WEBHOOK_PATH}=await import('../../tools/sepay/webhook-relay.mjs');let seen=[];const upstream=http.createServer(async(req,res)=>{const chunks=[];for await(const part of req)chunks.push(part);seen.push({path:req.url,body:Buffer.concat(chunks),headers:req.headers});res.writeHead(200,{'content-type':'application/json'});res.end('{"success":true}');});await new Promise(r=>upstream.listen(0,'127.0.0.1',r));t.after(()=>upstream.close());
 const relay=createWebhookRelay('http://127.0.0.1:'+upstream.address().port+WEBHOOK_PATH);await new Promise(r=>relay.listen(0,'127.0.0.1',r));t.after(()=>relay.close());const base='http://127.0.0.1:'+relay.address().port;
 const raw=Buffer.from('{ "content" : "TEST RAW ngân hàng" }'),headers={'content-type':'application/json','x-sepay-signature':'sha256='+'a'.repeat(64),'x-sepay-timestamp':String(Math.floor(Date.now()/1000)),authorization:'Bearer TEST_NEVER_FORWARD',cookie:'TEST_NEVER_FORWARD'};
 for(const route of ['/api/v1/wallet','/api/v1/admin/accounts','/api/v1/bookings','/api/v1/health',WEBHOOK_PATH+'?extra=true'])assert.equal((await fetch(base+route,{method:'POST',headers,body:raw})).status,404);
 assert.equal(seen.length,0);assert.equal((await fetch(base+WEBHOOK_PATH,{method:'GET'})).status,404);assert.equal((await fetch(base+WEBHOOK_PATH,{method:'POST',body:raw,headers:{'content-type':'application/json'}})).status,401);
 assert.equal((await fetch(base+WEBHOOK_PATH,{method:'POST',headers,body:Buffer.alloc(32769)})).status,413);
 const r=await fetch(base+WEBHOOK_PATH,{method:'POST',headers,body:raw});assert.equal(r.status,200);assert.deepEqual(await r.json(),{success:true});assert.equal(seen.length,1);assert.deepEqual(seen[0].body,raw);assert.equal(seen[0].headers['x-sepay-signature'],headers['x-sepay-signature']);assert.equal(seen[0].headers.authorization,undefined);assert.equal(seen[0].headers.cookie,undefined);
 for(const route of ['/api/v1/payments/sepay/wallet/webhook','/api/v1/payments/sepay/wallet-live-lab/webhook'])assert.equal((await fetch(base+route,{method:'POST',headers,body:raw})).status,404);
 assert.equal(seen.length,1);
 assert.throws(()=>createWebhookRelay('https://external.invalid'+WEBHOOK_PATH));assert.throws(()=>createWebhookRelay('http://127.0.0.1:3000/api/v1/admin'));
});
