// Real read-only Staff qualification through the Mobile coordinator/API/client.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{load}=require('./source-harness.cjs');
const root=path.resolve(__dirname,'../..'),base='http://127.0.0.1:3000/api/v1';
let completed=false;process.on('beforeExit',()=>{if(!completed){process.stderr.write('Incomplete P06-T041 HTTP acceptance\n');process.exitCode=1;}});
(async()=>{
 const environment=JSON.parse(fs.readFileSync(path.join(root,'.local/mvp48/web-browser-fixture.json'),'utf8'));
 if(!environment.scope.includes('mvp48_api_preview_20261016a'))throw Error('Dedicated NEW preview identity required');
 const fixture=JSON.parse(fs.readFileSync(path.join(root,'.local/mvp48/public-browser-fixture.json'),'utf8')),requests=[],results=[];
 let holdNext=false,release,arrive;const held=new Promise(r=>release=r),seen=new Promise(r=>arrive=r);
 const modules=load('src/context/expertSearch.ts',{also:['src/api/catalog.ts','src/api/catalogSearch.ts','src/mappers/catalog.ts'],mocks:{'../config/api':{API_BASE_URL:base}},globals:{fetch:async(url,init)=>{
  assert.ok(url.startsWith(base+'/'));assert.equal(init.method??'GET','GET');assert.equal(init.credentials,'omit');assert.equal(init.headers.has('Authorization'),false);assert.equal(init.headers.has('Cookie'),false);
  const hold=holdNext;holdNext=false;const response=await fetch(url,{...init,signal:init.signal??AbortSignal.timeout(15000)});
  requests.push({path:new URL(url).pathname.replace('/api/v1',''),query:new URL(url).search,status:response.status,method:'GET',bearer:false,heldAfterActualFetch:hold});
  if(hold){arrive();await held;}return response;
 }}}),api=modules.modules['src/api/catalog.ts'].catalogApi,search=modules.modules['src/api/catalogSearch.ts'].catalogSearchApi,mapper=modules.modules['src/mappers/catalog.ts'];
 const pass=scenario=>{results.push({scenario,status:'PASS'});process.stdout.write('PASS '+scenario+'\n');};
 const page=await search.search({branchId:fixture.branchId,businessId:fixture.businessId,search:fixture.keyword,sort:'price-asc',limit:2});
 const venues=mapper.groupSearchRows(page.items);assert.equal(venues.length,1);assert.equal(venues[0].servicesFromSearch[0].id,fixture.services[0].id);
 const store=modules.entry.createExpertSearch(venues);store.start();await store.reload();let snapshot=store.getSnapshot();
 assert.equal(snapshot.phase,'READY');assert.equal(snapshot.experts.length,fixture.staff.length);assert.deepEqual(Array.from(snapshot.experts,x=>x.id).sort(),fixture.staff.map(x=>x.id).sort());
 assert.ok(snapshot.experts.every(x=>x.branchId===fixture.branchId&&x.isBookable===true&&x.venue.id===fixture.branchId));
 assert.equal(snapshot.scopes[0].serviceId,fixture.services[0].id);assert.equal(snapshot.scopes[0].page,1);assert.equal(snapshot.scopes[0].total,fixture.staff.length);
 assert.equal(snapshot.hasMore,false);assert.ok(snapshot.experts.every(x=>!('userId'in x)&&!('rating'in x)&&!('title'in x)&&!('avatar'in x)));
 pass('Actual enriched Search rows feed real qualified bookable Staff for the first matching Service, preserving exact per-Branch page and safe fields');
 const count=requests.length;await store.loadMore();assert.equal(requests.length,count);pass('Real seven-Staff first page proves completion; loadMore makes no all-page or unrelated Staff requests');
 const second=await api.service(fixture.services[1].id),secondVenues=[{...venues[0],servicesFromSearch:[{...venues[0].servicesFromSearch[0],id:second.id}]}];
 const expected=await api.staff({branchId:fixture.branchId,serviceId:second.id,limit:20}),different=modules.entry.createExpertSearch(secondVenues);
 different.start();await different.reload();assert.equal(different.getSnapshot().phase,'READY');assert.deepEqual(Array.from(different.getSnapshot().experts,x=>x.id),Array.from(expected.items,x=>x.id));
 assert.equal(different.getSnapshot().scopes[0].serviceId,second.id);different.stop();pass('Changing first matching Service changes server qualification; no reuse of a previous professional list');
 const privateVenue={...venues[0],id:fixture.privateBranch.id,servicesFromSearch:[{...venues[0].servicesFromSearch[0],id:fixture.privateService.id,branchId:fixture.privateBranch.id}]},privateStore=modules.entry.createExpertSearch([privateVenue]);
 privateStore.start();await privateStore.reload();assert.equal(privateStore.getSnapshot().phase,'READY');assert.equal(privateStore.getSnapshot().experts.length,0);assert.equal(privateStore.getSnapshot().scopes[0].total,0);privateStore.stop();
 pass('Actual unapproved Branch/Service qualification exposes no private Staff and proves its scoped empty result');
 holdNext=true;const old=store.reload();await seen;store.stop();assert.equal(store.getSnapshot().experts.length,0);store.start();await store.reload();const current=store.getSnapshot();release();await old;
 assert.equal(store.getSnapshot(),current);assert.equal(current.phase,'READY');assert.equal(current.experts.length,fixture.staff.length);store.stop();const before=requests.length;await store.reload();await store.loadMore();assert.equal(requests.length,before);
 pass('Genuinely fetched Staff response held across stop/restart cannot publish into a fresh result; inactive callbacks dispatch nothing');
 const evidence={task:'P06-T041',status:'PASS',createdAt:new Date().toISOString(),scope:'Actual public Expert coordinator/catalog/client driven by current enriched Search over dedicated NEW PostgreSQL HTTP; read-only retained synthetic fixtures',results,requests,limits:['No full Search screen, Root navigation, native render or HUIT actor acceptance','Next-page/max4/RetryAfter/timeout edge cases covered by controlled HTTP offline tests, not fabricated live data','No schema/Backend/OLD/shared DB/Web/native/push/PR changes']};
 fs.writeFileSync(path.join(root,'.local/mvp48/mobile-expert-search-http-result.json'),JSON.stringify(evidence,null,2)+'\n');completed=true;process.stdout.write(JSON.stringify({task:evidence.task,status:'PASS',scenarios:results.length,requests:requests.length})+'\n');
})().catch(error=>{completed=true;process.stderr.write(error.stack+'\n');process.exitCode=1;});
