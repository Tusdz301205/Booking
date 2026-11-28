const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{load,mobileRequire}=require('./source-harness.cjs');
const plain=x=>JSON.parse(JSON.stringify(x)),settle=()=>new Promise(r=>setImmediate(r));
const location=()=>({id:randomUUID(),provinceId:randomUUID(),name:'TEST ONLY same name',code:randomUUID()});
function fixture(){const ward=location(),district=location(),business={id:randomUUID(),name:'TEST ONLY salon',slug:'test-only',description:null,contactEmail:null,contactPhone:null},branch={id:randomUUID(),businessId:business.id,name:'TEST ONLY branch',address:'TEST ONLY address',timezone:'Asia/Ho_Chi_Minh',district:null,ward},category={id:randomUUID(),businessId:business.id,name:'TEST ONLY category',slug:'test-only'},service={id:randomUUID(),branchId:branch.id,categoryId:category.id,name:'TEST ONLY service',description:null,price:'0',durationMinutes:15,status:'ACTIVE',isBookable:true,updatedAt:'2026-10-18T00:00:00.000Z'};return{ward,district,business,branch,category,service};}
const page=items=>({items,total:items.length,page:1,limit:20});
test('LOGIC-005 adapter accepts ward-only and dual-area branches, preserves legacy projection, rejects missing/malformed area',async()=>{
 const f=fixture();let value=f.branch;const {catalogApi}=load('src/api/catalog.ts',{mocks:{'../config/api':{API_BASE_URL:'https://test.invalid/api/v1'}},globals:{fetch:async()=>new Response(JSON.stringify(value))}});
 const decoded=await catalogApi.branch(f.branch.id);assert.equal(decoded.district,null);assert.equal(decoded.ward.id,f.ward.id);
 value={...f.branch,district:f.district};assert.equal((await catalogApi.branch(value.id)).district.id,f.district.id);
 value={...value};delete value.ward;assert.equal('ward'in await catalogApi.branch(value.id),false);
 for(const bad of [{...f.branch,ward:null},{...f.branch,ward:{...f.ward,id:'bad'}},{...f.branch,district:undefined}]){value=bad;await assert.rejects(catalogApi.branch(f.branch.id),e=>e.status===502);}
});
test('LOGIC-005 ward UUID travels as wardId only and ward lookup validates province without unfiltered fallback',async()=>{
 const f=fixture(),calls=[];const {catalogApi}=load('src/api/catalog.ts',{mocks:{'../config/api':{API_BASE_URL:'https://test.invalid/api/v1'}},globals:{fetch:async url=>{const u=new URL(url);calls.push(u);return new Response(JSON.stringify(page(u.pathname.endsWith('/wards')?[f.ward]:[])));}}});
 await catalogApi.services({wardId:f.ward.id});await catalogApi.businesses({wardId:f.ward.id});await catalogApi.wards({provinceId:f.ward.provinceId});
 for(const u of calls.slice(0,2)){assert.equal(u.searchParams.get('wardId'),f.ward.id);assert.equal(u.searchParams.has('districtId'),false);}assert.equal(calls[2].pathname,'/api/v1/locations/wards');
 const before=calls.length;await assert.rejects(catalogApi.services({wardId:'bad'}),e=>e.status===400);assert.equal(calls.length,before);
 await assert.rejects(catalogApi.wards({provinceId:randomUUID()}),e=>e.status===502);
});
test('LOGIC-005 search cards and venue groups retain true ward/district identities and reject area drift',()=>{
 const f=fixture(),{mapSearchPage,groupSearchRows}=load('src/mappers/catalog.ts');
 const rows=mapSearchPage(page([f.service]),{branches:[f.branch],businesses:[f.business],categories:[f.category]}).items;
 assert.equal(rows[0].districtId,null);assert.equal(rows[0].wardId,f.ward.id);assert.equal(groupSearchRows(rows)[0].wardId,f.ward.id);
 assert.throws(()=>groupSearchRows([...rows,{...rows[0],id:randomUUID(),wardId:randomUUID()}]),e=>e.status===502);
 const dual=mapSearchPage(page([f.service]),{branches:[{...f.branch,district:f.district}],businesses:[f.business],categories:[f.category]}).items[0];assert.equal(dual.districtId,f.district.id);assert.equal(dual.wardId,f.ward.id);
});
test('LOGIC-005 search rejects changed branch ward before fetching unrelated business/category data',async()=>{
 const f=fixture(),calls=[];const {catalogSearchApi}=load('src/api/catalogSearch.ts',{mocks:{'../config/api':{API_BASE_URL:'https://test.invalid/api/v1'}},globals:{fetch:async url=>{const u=new URL(url);calls.push(u.pathname);return new Response(JSON.stringify(u.pathname.endsWith('/services')?page([f.service]):f.branch));}}});
 await assert.rejects(catalogSearchApi.search({wardId:randomUUID()}),e=>e.status===409);assert.equal(calls.length,2);assert.ok(calls.every(p=>p.endsWith('/services')||p.includes('/branches/')));
});
test('LOGIC-005 ward-only combo and expert projections work without substituting a ward UUID for a district',()=>{
 const f=fixture(),{mapComboCard}=load('src/mappers/combos.ts'),combo={id:randomUUID(),branchId:f.branch.id,name:'TEST ONLY combo',description:null,price:'1.50',active:true,updatedAt:f.service.updatedAt,members:[{serviceId:f.service.id,variantId:null,quantity:2,sortOrder:0,service:{name:f.service.name,price:'1',durationMinutes:5},variant:null}],totalUnits:2,durationMinutes:10};
 const card=mapComboCard(combo,f.branch);assert.equal(card.districtId,null);assert.equal(card.wardId,f.ward.id);assert.equal(card.priceLabel,'1,5 đ');
 const {mapSearchPage,groupSearchRows}=load('src/mappers/catalog.ts'),{expertTargets}=load('src/context/expertSearch.ts',{mocks:{'../api/catalog':{catalogApi:{}}}}),rows=mapSearchPage(page([f.service]),{branches:[f.branch],businesses:[f.business],categories:[f.category]}).items,venues=groupSearchRows(rows),targets=expertTargets(venues);assert.equal(targets[0].venue.districtId,null);assert.equal(targets[0].venue.wardId,f.ward.id);assert.equal(targets[0].serviceId,f.service.id);
 assert.throws(()=>expertTargets([{...venues[0],wardId:randomUUID()}]),e=>e.status===400);
});
test('LOGIC-005 real Home hooks pass wardId to service discovery while retaining existing global rails',async()=>{
 const ward=location();let f;f=require('./home-catalog-fixture.cjs').setup({handle:async url=>{const u=new URL(url);if(u.pathname.endsWith('/services'))return new Response(JSON.stringify({...page([f.services[0]]),limit:Number(u.searchParams.get('limit'))}));}});f.branches[0].district=null;f.branches[0].ward=ward;
 let view;for(let n=0;n<7;n++){view=f.h.render(undefined,ward.id);f.h.flush();await settle();}assert.equal(view.venues.length,1);assert.equal(view.venues[0].wardId,ward.id);assert.equal(view.venues[0].districtId,null);assert.equal(view.combos.length,1);
 const service=f.requests.find(r=>r.route==='/services');assert.equal(service.q.get('wardId'),ward.id);assert.equal(service.q.has('districtId'),false);for(const r of f.requests.filter(r=>r.route==='/combos'||r.route==='/services/categories'))assert.equal(r.q.has('wardId'),false);f.h.dispose();
});
test('LOGIC-005 provider keeps ward and district mutually exclusive, copied/frozen and clears both for all areas',()=>{
 const React=mobileRequire('react'),states=[],memos=[];let i=0,m=0;const hooks={...React,useState:v=>{const n=i++;if(!(n in states))states[n]=v;return[states[n],v=>states[n]=v];},useMemo:(fn,deps)=>{const n=m++;if(!memos[n]||deps.some((v,j)=>v!==memos[n].deps[j]))memos[n]={deps,value:fn()};return memos[n].value;}};
 const module=load('src/context/DistrictContext.tsx',{mocks:{react:hooks}}),render=()=>{i=m=0;return module.DistrictProvider({children:null}).props.value;},ward=location(),district=location();let value=render();value.selectWard(ward);ward.name='MUTATED';value=render();assert.equal(value.selectedDistrictId,undefined);assert.equal(value.selectedWardId,ward.id);assert.equal(value.selectedLocationLabel,'TEST ONLY same name');assert.ok(Object.isFrozen(value.wardSelection));
 value.selectDistrict(district);value=render();assert.equal(value.selectedWardId,undefined);assert.equal(value.selectedDistrictId,district.id);value.selectWard(ward);render().selectDistrict(null);value=render();assert.equal(value.selectedWardId,undefined);assert.equal(value.selectedDistrictId,undefined);
});
test('LOGIC-005 picker defaults to wards, selects duplicate names by UUID and fences callbacks across area kinds with identical IDs',async()=>{
 const {harness}=require('./district-picker-harness.cjs'),h=harness(),a=location(),b=location(),chosen=[];h.props.onSelectWard=v=>chosen.push(v);h.props.selectedWard=null;
 h.render();h.flush();await settle();assert.equal(new URL(h.calls[0].url).pathname,'/api/v1/locations/wards');h.reply(0,[a,b]);await settle();const old=h.render();h.flush();assert.equal(old.props.options.length,3);old.props.onSelect(b.id);assert.equal(chosen[0].id,b.id);
 h.segment(old).props.onChange('district');let current=h.render();assert.equal(current.props.options.length,1);old.props.onSelect(a.id);assert.equal(chosen.length,1);h.flush();await settle();assert.equal(new URL(h.calls[1].url).pathname,'/api/v1/locations/districts');h.reply(1,[a]);await settle();current=h.render();h.flush();old.props.onSelect(a.id);assert.equal(chosen.length,1);current.props.onSelect(a.id);assert.equal(h.selected[0].id,a.id);h.dispose();
});
test('LOGIC-005 Search preserves three tabs, filters venue branches by true ward and hides old venue data synchronously on area change',async()=>{
 const f=fixture(),{harness}=require('./search-screen-harness.cjs'),requests=[];const h=harness({ward:f.ward,transport:async url=>{const u=new URL(url);requests.push(u);const route=u.pathname.replace('/api/v1','');let value=page([]);if(route==='/branches')value=page([{...f.branch,business:f.business}]);value={...value,limit:Number(u.searchParams.get('limit')),page:Number(u.searchParams.get('page'))};return new Response(JSON.stringify(value));}});
 const paint=async()=>{let tree;for(let n=0;n<6;n++){tree=h.render();h.flush();await settle();}return tree;};let tree=await paint();assert.equal(h.find(tree,'Segmented').props.options.length,3);h.find(tree,'Segmented').props.onChange('venues');tree=await paint();assert.equal(h.find(tree,'FlatList').props.data.length,1,JSON.stringify({requests:requests.map(u=>u.href),text:h.text(tree)}));assert.equal(h.find(tree,'FlatList').props.data[0].branch.ward.id,f.ward.id);
 for(const request of requests.filter(u=>/\/(branches|services)$/.test(u.pathname))){assert.equal(request.searchParams.get('wardId'),f.ward.id);assert.equal(request.searchParams.has('districtId'),false);}
 h.setWard(location());tree=h.render();assert.equal(h.find(tree,'FlatList').props.data.length,0);h.flush();await settle();h.dispose();
});
