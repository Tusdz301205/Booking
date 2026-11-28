const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const path=require('node:path'),vm=require('node:vm');
const {build}=require('esbuild');

test('explore ward links round-trip without changing district links or allowing invalid identifiers',async()=>{
 const {publicExploreQuery,publicExploreSearch}=await import('../src/utils/publicCatalog.js'),wardId=randomUUID(),districtId=randomUUID();
 for(const filters of [{wardId},{districtId},{wardId,districtId}]){
  const query=publicExploreQuery(new URLSearchParams({...filters,serviceQuery:'Tóc',sort:'name'}));for(const [key,value]of Object.entries(filters))assert.equal(query[key],value);
  assert.deepEqual(publicExploreQuery(publicExploreSearch(query)),query);
 }
 assert.throws(()=>publicExploreQuery('wardId=invalid'));
 assert.throws(()=>publicExploreQuery(`wardId=${wardId}&wardId=${wardId}`));
});

test('public API forwards wardId as an additive filter and keeps anonymous requests',async()=>{
 const result=await build({entryPoints:[path.resolve(__dirname,'../src/api/publicCatalogApi.js')],bundle:true,write:false,platform:'node',format:'cjs',define:{'import.meta.env':'{}'}});
 const requests=[],module={exports:{}},fetch=async(url,options)=>{requests.push({url,options});return {ok:true,json:async()=>({})};};
 vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,URLSearchParams,fetch});
 const api=module.exports.publicCatalogApi,wardId=randomUUID(),districtId=randomUUID();
 await api.services({wardId});await api.businesses({wardId,districtId});await api.wards({search:'An Đông'});await api.districts({search:'Quận 1'});
 assert.match(requests[0].url,new RegExp('wardId='+wardId));assert.match(requests[1].url,new RegExp('wardId='+wardId));assert.match(requests[1].url,new RegExp('districtId='+districtId));assert.match(requests[2].url,/\/locations\/wards\?/);assert.match(requests[3].url,/\/locations\/districts\?/);
 assert.ok(requests.every(request=>request.options.credentials==='omit'));
});

test('combined area pages preserve current wards and old districts with correct independent pagination',async()=>{
 const picker=path.resolve(__dirname,'../src/components/public/PublicLookupPicker.jsx');
 const built=await build({entryPoints:[picker],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',packages:'external',loader:{'.css':'empty'},plugins:[{name:'area-api-fixture',setup(b){b.onResolve({filter:/\/publicCatalogApi$/},()=>({path:'area-api-fixture',external:true}));}}]});
 const wardId=randomUUID(),districtId=randomUUID(),calls=[],publicCatalogApi={wards:async query=>{calls.push(['ward',query]);return {items:query.page<=3?[{id:wardId,name:'Phường An Đông'}]:[],total:60,page:query.page,limit:20};},districts:async query=>{calls.push(['district',query]);return {items:query.page===1?[{id:districtId,name:'Quận 1'}]:[],total:10,page:query.page,limit:20};}};
 const module={exports:{}},customRequire=id=>id==='area-api-fixture'?{publicCatalogApi}:require(id);
 vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,require:customRequire,URL,URLSearchParams,console});
 const query={page:1,limit:20,search:''},first=await module.exports.publicAreaPage(query);assert.equal(first.total,70);assert.equal(first.totalPages,3);assert.deepEqual(Array.from(first.items,item=>item.id),['ward:'+wardId,'district:'+districtId]);
 const last=await module.exports.publicAreaPage({...query,page:3});assert.equal(last.totalPages,3);assert.deepEqual(Array.from(last.items,item=>item.id),['ward:'+wardId]);assert.equal(calls.length,4);
});
