import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const WEBHOOK_PATH='/api/v1/payments/sepay/wallet/test/webhook';
const LIMIT=32768;
// This loopback-only server exposes exactly one raw-body HMAC webhook route.
// It never forwards cookies, bearer tokens, arbitrary destinations or API paths.
export function createWebhookRelay(target='http://127.0.0.1:3000'+WEBHOOK_PATH){
 const destination=new URL(target);
 if(destination.protocol!=='http:'||!['127.0.0.1','localhost'].includes(destination.hostname)||destination.pathname!==WEBHOOK_PATH||destination.search||destination.hash||destination.username||destination.password)throw Error('Only the fixed local webhook is a valid relay target');
 return http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const fail=(status)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify({success:false}));};
  if(req.method!=='POST'||req.url!==WEBHOOK_PATH)return fail(404);
  if(!/^application\/json(?:\s*;|\s*$)/i.test(req.headers['content-type']||'')||req.headers['content-encoding']&&req.headers['content-encoding']!=='identity')return fail(415);
  const signature=req.headers['x-sepay-signature'],timestamp=req.headers['x-sepay-timestamp'];
  if(typeof signature!=='string'||!/^sha256=[a-f0-9]{64}$/i.test(signature)||typeof timestamp!=='string'||!/^\d{10,11}$/.test(timestamp))return fail(401);
  if(req.headers['content-length']&&(!/^\d+$/.test(req.headers['content-length'])||Number(req.headers['content-length'])>LIMIT))return fail(413);
  try{
   const chunks=[];let length=0;for await(const part of req){length+=part.length;if(length>LIMIT)return fail(413);chunks.push(part);}
   const response=await fetch(destination,{method:'POST',body:Buffer.concat(chunks),headers:{'content-type':'application/json','x-sepay-signature':signature,'x-sepay-timestamp':timestamp},redirect:'manual',signal:AbortSignal.timeout(10000)});
   if(response.status!==200&&response.status!==201)return fail(response.status>=400&&response.status<=599?response.status:502);
   const data=await response.json();if(data?.success!==true)return fail(502);
   res.writeHead(response.status,{'content-type':'application/json'});res.end('{"success":true}');
  }catch{if(!res.headersSent)fail(503);else res.end();}
 });
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const port=Number(process.env.GLOWME_WEBHOOK_RELAY_PORT??4310);if(!Number.isInteger(port)||port<1024||port>65535||port===3000)throw Error('Invalid dedicated relay port');
 const server=createWebhookRelay();server.requestTimeout=15000;server.headersTimeout=10000;
 server.listen(port,'127.0.0.1',()=>console.log('Webhook-only relay listening on 127.0.0.1:'+port+WEBHOOK_PATH));
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close());
}
