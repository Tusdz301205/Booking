'use strict';
// Actual localhost reads and short-lived login/logout sessions. No booking/catalog mutations.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const seed=require('./seed-owner-showcase-complete.cjs'),original=require('./seed-customer-showcase.cjs');
const root=path.resolve(__dirname,'../..'),base='http://127.0.0.1:3000/api/v1';
async function main(){
 const local=path.join(root,'.local/mvp48'),credentials=JSON.parse(fs.readFileSync(path.join(local,'owner-addon-credentials.json'))),receipt=JSON.parse(fs.readFileSync(path.join(local,'owner-addon-apply.json')));
 assert.equal(receipt.scope,seed.SCOPE);assert.equal(receipt.database,seed.DATABASE);
 const p=seed.plan({anchor:receipt.anchor,asOf:receipt.asOf}),branch=p.branchId,business=original.id('nang-mong:business'),checks=[];let sessionsCreatedAndRevoked=0;
 async function read(route,token,status=200){const response=await fetch(base+route,{headers:token?{authorization:'Bearer '+token}:{}});assert.equal(response.status,status,route);if(status!==200)return null;return response.json();}
 async function session(email,password,workspace,fn){await new Promise(resolve=>setTimeout(resolve,8000));const response=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,workspace,refreshTokenTransport:'BODY'})});assert.equal(response.status,200,'Login '+email);const auth=await response.json();try{assert.equal(auth.workspace,workspace);await fn(auth);}finally{const logout=await fetch(base+'/auth/logout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({refreshToken:auth.refreshToken})});assert.equal(logout.status,200,'Server logout');sessionsCreatedAndRevoked++;}}
 for(const owner of p.activations)await session(owner.email,credentials.OWNER_SHOWCASE_OWNER_PASSWORD,'SALON',async auth=>{const mine=await read('/business/mine?page=1&limit=20',auth.accessToken);assert.equal(mine.total,1);assert.equal(mine.items[0].id,owner.businessId);checks.push('Owner scope '+owner.key);});
 const customerRows=p.ops.filter(o=>o.model==='user'&&o.data.passwordHash==='ENV:CUSTOMER');
 for(const [index,row]of customerRows.entries())await session(row.data.email,credentials.OWNER_SHOWCASE_CUSTOMER_PASSWORD,'CUSTOMER',async auth=>{
  const token=auth.accessToken,page=await read('/bookings/mine?page=1&limit=10&tab=all',token),expected=p.bookings.filter(b=>b.customerId===seed.id('customer-profile:'+index));assert.equal(page.total,expected.length);assert.ok(page.items.every(b=>expected.some(x=>x.id===b.id)));
  for(const booking of page.items){const detail=await read('/bookings/'+booking.id,token);assert.equal(detail.id,booking.id);}
  const plans=await read('/recurring/mine?page=1&limit=10',token);assert.equal(plans.total,index<3?1:0);for(const plan of plans.items){const detail=await read('/recurring/'+plan.id,token);assert.equal(detail.occurrences.length,2);assert.equal(detail.status,'ACTIVE');}
  const saved=await read('/saved-services?page=1&limit=10',token);assert.equal(saved.total,2);const inbox=await read('/notifications?page=1&limit=20&state=all',token);assert.ok(inbox.total>0);
  await read('/bookings/'+seed.PROTECTED[0],token,404);checks.push('Customer '+(index+1)+' bookings/recurring/saved/inbox/isolation');
 });
 await session('addon-v2-reception@showcase.example.invalid',credentials.OWNER_SHOWCASE_RECEPTIONIST_PASSWORD,'SALON',async auth=>{
  const token=auth.accessToken;assert.equal(auth.scopes.length,1);assert.equal(auth.scopes[0].branchId,branch);
  const from=new Date(receipt.anchor+'T00:00:00Z'),to=new Date(+from+30*86400000),q=new URLSearchParams({from:from.toISOString(),to:to.toISOString(),page:1,limit:100});const calendar=await read('/bookings/by-branch/'+branch+'?'+q,token);assert.ok(calendar.items.length>0);assert.ok(calendar.items.every(b=>b.branch.id===branch));
  const requests=await read('/bookings/change-requests?'+new URLSearchParams({branchId:branch,status:'ALL',page:1,limit:20}),token);assert.equal(requests.total,3);
  await read('/bookings/by-branch/'+original.id('nang-mong:branch')+'?'+q,token,403);checks.push('Receptionist new branch only/calendar/3 requests');
 });
 const services=await read('/services?branchId='+branch+'&page=1&limit=20');assert.equal(services.total,6);
 const staff=await read('/staff?branchId='+branch+'&page=1&limit=20');assert.equal(staff.total,3);
 const combos=await read('/combos?branchId='+branch+'&page=1&limit=20');assert.equal(combos.total,1);
 for(const kind of ['business','branch','staff','service','combo']){const target={business,branch,staff:seed.id('staff:0'),service:seed.id('service:0'),combo:seed.id('combo')}[kind],gallery=await read('/media/gallery/public/'+kind+'/'+target+'?page=1&limit=20');assert.ok(gallery.items.length>0,kind+' gallery');for(const image of gallery.items){const bytes=await fetch('http://127.0.0.1:3000'+image.contentUrl);assert.equal(bytes.status,200);assert.ok((await bytes.arrayBuffer()).byteLength>100);}}
 const quoteResponse=await fetch(base+'/bookings/preview-price',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({branchId:branch,selections:[{comboId:seed.id('combo'),quantity:1}]})});assert.equal(quoteResponse.status,200);const quote=await quoteResponse.json();assert.equal(Number(quote.totalOriginalAmount),420000);assert.equal(Number(quote.totalDiscountAmount),75600);assert.equal(Number(quote.totalEstimatedAmount),344400);checks.push('Public catalog/galleries/decoded bytes/18% combo quote');
 const report={status:'PASS',timestamp:new Date().toISOString(),scope:seed.SCOPE,database:seed.DATABASE,checks,sessionsCreatedAndRevoked,bookingCatalogMutations:0,limitations:['HTTP reads/auth sessions only; no browser/native visual claim','Seeded histories are fictional development data, not workflow acceptance']};
 fs.writeFileSync(path.join(root,'docs/beautybook-mvp48/evidence/owner-showcase-api.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
