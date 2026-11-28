const {test}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto'),path=require('node:path'),vm=require('node:vm'),esbuild=require('esbuild');

async function load(file,stubStore){
 const result=await esbuild.build({entryPoints:[path.resolve(__dirname,'../src',file)],bundle:true,write:false,format:'cjs',platform:'node',packages:'external',loader:{'.css':'empty'},define:{'import.meta.env':'{}'},plugins:[{name:'audit-local-stubs',setup(build){
  build.onResolve({filter:/\/apiClient(?:\.js)?$/},()=>({path:'audit-api',external:true}));
  if(stubStore)build.onResolve({filter:/\/authStore(?:\.js)?$/},()=>({path:'audit-store',external:true}));
 }}]});
 const module={exports:{}};const lookup=name=>name==='audit-api'?{authApi:{},businessApi:{}}:name==='audit-store'?{useAuthStore:stubStore}:require(name);
 vm.runInThisContext('(function(require,module,exports){'+result.outputFiles[0].text+'\n})',{filename:file})(lookup,module,module.exports);
 return module.exports;
}
const userId=randomUUID(),sessionId=randomUUID(),businessA=randomUUID(),businessB=randomUUID();
const context=(scopes,onboardingRequired=false)=>({accessToken:'test-token',sessionId,workspace:'SALON',onboardingRequired,user:{id:userId,fullName:'Test only'},scopes:scopes.map(businessId=>({role:'BUSINESS_OWNER',businessId,branchId:null}))});

test('last-draft onboarding clears only stale tenant selection; ordinary grant revocation remains gated',async()=>{
 const priorStorage=global.localStorage,data=new Map();global.localStorage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 try{
  const {useAuthStore:store}=await load('store/authStore.js');
  store.getState().setSession(context([businessA]));store.getState().selectBusiness(businessA);
  store.getState().setSession(context([],true));
  assert.equal(store.getState().user.onboardingRequired,true);assert.equal(store.getState().selectedBusinessId,null);assert.equal(store.getState().selectionRequired,false);assert.equal(store.getState().can('owner.onboard'),true);assert.equal(store.getState().can('business.manage',{businessId:businessA}),false);
  store.getState().setSession(context([businessA,businessB]));store.getState().selectBusiness(businessB);
  store.getState().setSession(context([businessA,businessB]));assert.equal(store.getState().selectedBusinessId,businessB);assert.equal(store.getState().selectionRequired,false);
  store.getState().setSession(context([businessA]));assert.equal(store.getState().selectionRequired,true);assert.equal(store.getState().selectedBusinessId,null);
  assert.throws(()=>store.getState().selectBusiness(businessB),/không có quyền/);
 }finally{if(priorStorage===undefined)delete global.localStorage;else global.localStorage=priorStorage;}
});

test('server-confirmed onboarding ignores a discarded draft URL without granting tenant access',async()=>{
 const stub=()=>({});stub.getState=()=>({});const {businessRouteChoice}=await load('components/layout/BusinessSelector.jsx',stub);
 const onboardingUser={id:userId,workspace:'SALON',onboardingRequired:true,scopes:[]};
 const choice=businessRouteChoice({zone:'salon',user:onboardingUser,selectedBusinessId:businessA,selectionRequired:true,search:'?businessId='+businessA});
 assert.equal(choice.ready,true);assert.equal(choice.present,true);assert.equal(choice.validCandidate,false);assert.equal(choice.required,false);assert.deepEqual(choice.owners,[]);
 const ordinary={...onboardingUser,onboardingRequired:false,scopes:[{code:'BUSINESS_OWNER',businessId:businessB,branchId:null}]};
 const denied=businessRouteChoice({zone:'salon',user:ordinary,selectedBusinessId:businessB,selectionRequired:false,search:'?businessId='+businessA});assert.equal(denied.ready,false);assert.equal(denied.invalid,true);
});

test('one account can publish customer and salon onboarding contexts without leaking workspace or tenant permissions',async()=>{
 const priorStorage=global.localStorage,data=new Map();global.localStorage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 try{
  const {useAuthStore:store}=await load('store/authStore.js');
  const customer={...context([]),workspace:'CUSTOMER',scopes:[{role:'CUSTOMER',businessId:null,branchId:null}]};
  store.getState().setSession(customer);
  assert.equal(store.getState().isCustomer(),true);assert.equal(store.getState().can('customer.booking'),true);assert.equal(store.getState().can('owner.onboard'),false);

  // The server has selected SALON for the same mixed-role account and returned
  // only that workspace's empty scopes plus its narrow onboarding permission.
  store.getState().setSession(context([],true));
  assert.equal(store.getState().user.workspace,'SALON');assert.equal(store.getState().user.onboardingRequired,true);
  assert.deepEqual(store.getState().user.scopes,[]);assert.equal(store.getState().isCustomer(),false);
  assert.equal(store.getState().can('owner.onboard'),true);assert.equal(store.getState().can('customer.booking'),false);
  assert.equal(store.getState().can('business.manage',{businessId:businessA}),false);assert.equal(store.getState().can('branch.manage',{businessId:businessA}),false);
  assert.deepEqual(store.getState().activeContext(),{tenantId:null,branchId:null});assert.equal(store.getState().selectionRequired,false);

  store.getState().setSession(context([businessB]));
  assert.equal(store.getState().user.onboardingRequired,false);assert.equal(store.getState().selectedBusinessId,businessB);
  assert.equal(store.getState().can('business.manage',{businessId:businessB}),true);assert.equal(store.getState().can('business.manage',{businessId:businessA}),false);
  assert.equal(store.getState().can('customer.booking'),false);

  store.getState().setSession(customer);
  assert.equal(store.getState().isCustomer(),true);assert.equal(store.getState().can('customer.booking'),true);assert.equal(store.getState().can('owner.onboard'),false);
  assert.equal(store.getState().selectedBusinessId,null);assert.deepEqual(store.getState().activeContext(),{tenantId:null,branchId:null});
  assert.equal(store.getState().can('business.manage',{businessId:businessB}),false);
 }finally{if(priorStorage===undefined)delete global.localStorage;else global.localStorage=priorStorage;}
});
