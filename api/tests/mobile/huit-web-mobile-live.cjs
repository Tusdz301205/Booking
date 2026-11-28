// HUIT-W01: actual Web adapters mutate a fresh synthetic resource, then the
// original Mobile screen/adapter observes the same UUID and changed fields.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto');
const {harness:webHarness}=require('../backend/web-auth-harness.cjs');
const {harness:mobileHarness}=require('./public-resource-harness.cjs');
const root=path.resolve(__dirname,'../..'),base='http://127.0.0.1:3000/api/v1';
let completed=false;
process.once('beforeExit',()=>{if(!completed){process.stderr.write('Incomplete HUIT-W01 linked proof\n');process.exitCode=1;}});
(async()=>{
 const env=JSON.parse(fs.readFileSync(path.join(root,'.local/mvp48/web-browser-fixture.json')));
 const fixture=JSON.parse(fs.readFileSync(path.join(root,'.local/mvp48/public-browser-fixture.json')));
 assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
 const calls=[],observations=[],screens=[],cleanup={};let cookie='',sessionId,category,service,branch,loggedIn=false,error;
 const web=webHarness({transport:async(url,init)=>{
  const u=new URL(url);assert.equal(u.origin,'https://web-test.invalid');
  const headers=new Headers(init.headers);if(cookie)headers.set('cookie',cookie);
  const response=await fetch(base+u.pathname.replace('/api/v1','')+u.search,{...init,headers,signal:AbortSignal.timeout(20000)});
  if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
  if(u.pathname==='/api/v1/auth/login'&&response.ok)sessionId=(await response.clone().json()).sessionId;
  calls.push({client:'original Web adapters',method:init.method??'GET',path:u.pathname,query:u.search,status:response.status});return response;
 }});
 const all=(tree,type)=>{const found=[];function walk(n){if(!n||typeof n!=='object')return;if(Array.isArray(n))return n.forEach(walk);if(n.type===type)found.push(n);walk(n.props?.children);if(typeof n.type==='function'&&n.type.name==='DetailPageStatus')walk(n.type(n.props));}walk(tree);return found;};
 const text=tree=>all(tree,'Text').map(n=>{const flat=v=>Array.isArray(v)?v.map(flat).join(''):typeof v==='string'||typeof v==='number'?String(v):'';return flat(n.props.children);}).join(' ');
 async function observe(expected,previous){
  const receipts=[],h=mobileHarness({entry:'src/screens/ServiceDetailScreen.tsx',clock:false,base,mocks:{
   'react-native':{Text:'Text',View:'View',ScrollView:'ScrollView',Image:'Image',Pressable:'Pressable',StyleSheet:{create:v=>v}},
   '@react-navigation/native':{useIsFocused:()=>true},'../ui':Object.fromEntries(['AppButton','Avatar','EmptyState','LoadingState','Notice','ScreenHeader'].map(k=>[k,k])),
   '../components/DiscoveryReviews':{__esModule:true,default:'DiscoveryReviews'},
  },transport:async(url,init)=>{
   assert.ok(url.startsWith(base+'/'));assert.equal(init.method??'GET','GET');assert.equal(init.credentials,'omit');
   for(const name of ['Authorization','Cookie','Proxy-Authorization'])assert.equal(init.headers.has(name),false);
   const response=await fetch(url,{...init,signal:init.signal??AbortSignal.timeout(20000)}),body=await response.text(),u=new URL(url);
   const receipt={client:'original Mobile adapter/screen',method:'GET',path:u.pathname,query:u.search,status:response.status};
   if(u.pathname==='/api/v1/services/'+service.id&&response.ok){const row=JSON.parse(body);receipt.resource={id:row.id,branchId:row.branchId,name:row.name,price:row.price,durationMinutes:row.durationMinutes};}
   receipts.push(receipt);return new Response(body,{status:response.status,headers:response.headers});
  }});screens.push(h);
  const props={route:{name:'ServiceDetail',key:'TEST ONLY HUIT '+randomUUID(),params:{serviceId:service.id}},navigation:{navigate:()=>{},push:()=>{},goBack:()=>{}}};
  const render=()=>h.render(props),deadline=Date.now()+20000;
  const price=new Intl.NumberFormat('vi-VN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(expected.price))+' đ';
  try{
   while(Date.now()<deadline){const tree=render();h.flush();const body=text(tree),primary=receipts.find(r=>r.resource);
    if(primary&&body.includes(expected.name)&&body.includes(price)&&all(tree,'LoadingState').length===0&&h.calls.length===receipts.length){
     assert.equal(primary.resource.id,service.id);assert.equal(primary.resource.branchId,branch.id);assert.equal(primary.resource.name,expected.name);assert.equal(primary.resource.price,expected.price);
     assert.ok(receipts.every(r=>r.status===200));assert.equal(all(tree,'EmptyState').length,0);if(previous)assert.equal(body.includes(previous.name),false);
     observations.push({resourceId:service.id,expected:{...expected},actual:primary.resource,renderedName:true,renderedDecimalPrice:true,previousNameAbsent:previous?true:null,requests:receipts});return;
    }
    await new Promise(resolve=>setTimeout(resolve,5));
   }
   throw Error('Original Mobile screen did not observe Web mutation');
  }finally{h.dispose();assert.equal(h.late,0);}
 }
 try{
  await web.store.getState().login(env.owner.email,env.password);loggedIn=true;assert.match(sessionId,/^[a-f0-9-]{36}$/);
  branch=await web.api.branchesApi.getById(fixture.branchId);assert.equal(branch.id,fixture.branchId);
  category=await web.api.categoriesApi.create(branch.businessId,{name:'TEST ONLY HUIT '+randomUUID(),slug:'huit-'+randomUUID()});
  const before={name:'TEST ONLY HUIT before '+randomUUID(),price:'11223.45',durationMinutes:30};
  service=await web.api.servicesApi.create(branch.id,{...before,categoryId:category.id,status:'ACTIVE',isBookable:true});
  assert.equal(service.branchId,branch.id);assert.equal(service.name,before.name);assert.equal(service.price,before.price);await observe(before);
  const after={name:'TEST ONLY HUIT after '+randomUUID(),price:'22334.56',durationMinutes:35};
  const updated=await web.api.servicesApi.update(service.id,after);assert.equal(updated.id,service.id);assert.equal(updated.name,after.name);assert.equal(updated.price,after.price);await observe(after,before);
 }catch(e){error=e;}finally{
  for(const h of screens)h.dispose();
  if(service)try{await web.api.servicesApi.remove(service.id);cleanup.serviceSoftRemoved=true;}catch(e){error??=e;cleanup.serviceSoftRemoved=false;}
  if(category)try{await web.api.categoriesApi.remove(branch.businessId,category.id);cleanup.categorySoftRemoved=true;}catch(e){error??=e;cleanup.categorySoftRemoved=false;}
  if(loggedIn)try{await web.store.getState().logout();cleanup.logoutAcknowledged=calls.some(c=>c.path==='/api/v1/auth/logout'&&c.status===200);}catch(e){error??=e;cleanup.logoutAcknowledged=false;}
 }
 if(error)throw error;
 assert.equal(observations.length,2);assert.ok(Object.values(cleanup).every(Boolean));assert.ok(calls.every(c=>c.status>=200&&c.status<300));
 const sourceHashes=Object.fromEntries(['tests/mobile/huit-web-mobile-live.cjs','tests/mobile/public-resource-harness.cjs','tests/mobile/source-harness.cjs','tests/backend/web-auth-harness.cjs',require('../workspace.cjs').mobilePath("src/screens/ServiceDetailScreen.tsx"),require('../workspace.cjs').mobilePath("src/api/catalog.ts"),'../web/src/api/apiClient.js','../web/src/store/authStore.js'].map(p=>[p,createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex')]));
 const result={task:'P08-T004',requirement:'HUIT-W01',status:'PASS',createdAt:new Date().toISOString(),scope:'Actual original Web catalog adapters create/update same fresh Service, then original Mobile ServiceDetail screen and anonymous adapter display exact same UUID/name/Decimal price over NEW preview API/PostgreSQL; controlled React/Native ports',database:'mvp48_api_preview_20261016a',sessionId,branchId:branch.id,businessId:branch.businessId,categoryId:category.id,serviceId:service.id,webRequests:calls,observations,cleanup,sourceHashes,limits:['Not a shared Chrome/native/emulator E2E; actual original source screen/adapter with controlled Native ports','Only fresh synthetic Category/Service soft-removed; prior fixtures/resources untouched','No Product/schema/OLD or DB reset changes; Owner session logged out; physical deletion not used']};
 fs.writeFileSync(path.join(root,'.local/mvp48/huit-web-mobile-result.json'),JSON.stringify(result,null,2)+'\n');completed=true;
 console.log(JSON.stringify({status:'PASS',requirement:result.requirement,webRequests:calls.length,mobileObservations:observations.length,mobileRequests:observations.reduce((n,o)=>n+o.requests.length,0),cleanup}));
})().catch(e=>{completed=true;console.error(e.stack);process.exitCode=1;});
