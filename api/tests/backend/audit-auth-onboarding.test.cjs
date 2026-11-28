const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');

// Compile these service sources in memory. No app/server, .env, Prisma client,
// SMTP, database fixtures, build output or migrations are loaded by this test.
const modules=new Map();
function source(relative){
 const filename=path.resolve(__dirname,'../../src',relative);
 if(modules.has(filename))return modules.get(filename).exports;
 const module={exports:{}};modules.set(filename,module);
 const compiled=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true,emitDecoratorMetadata:false}}).outputText;
 const localRequire=name=>{
  if(name.endsWith('/generated/prisma/client.js'))return {Prisma:require('./source-authority.cjs').Prisma};
  if(name.endsWith('/media-access.js'))return {lockMediaUpload:async()=>{throw Error('Unused upload path');}};
  if(name.startsWith('.')&&name.endsWith('.js')){
   const target=path.resolve(path.dirname(filename),name.replace(/\.js$/,'.ts'));
   if(fs.existsSync(target))return source(path.relative(path.resolve(__dirname,'../../src'),target));
  }
  return require(name);
 };
 vm.runInThisContext('(function(require,module,exports){'+compiled+'\n})',{filename})(localRequire,module,module.exports);
 return module.exports;
}
const {AuthService}=source('auth/auth.service.ts'),{BusinessesService}=source('businesses/businesses.service.ts'),{canStartOwnerOnboarding}=source('auth/owner-onboarding.ts');

function fixture({history=[],grant=true,grantExpiresAt=null,owner=true,customer=false,platform=false,verified=false,linked=false}={}){
 const user={id:'user-test',email:'owner@example.invalid',fullName:'Test only',isActive:true,deletedAt:null,passwordHash:'untrusted-original-password',googleSubject:linked?'google-test':null,isEmailVerified:verified};
 const profile=owner?{id:'owner-test',userId:user.id,deletedAt:null}:null;
 const state={user,history:history.map((b,index)=>({id:'business-'+index,ownerId:profile?.id,status:'DRAFT',deletedAt:null,...b})),sessions:[],updates:[],refreshes:[],audit:[]};
 const grants=grant?state.history.map(b=>({id:'grant-'+b.id,userId:user.id,role:{code:'BUSINESS_OWNER'},businessId:b.id,branchId:null,expiresAt:grantExpiresAt,business:{deletedAt:b.deletedAt,owner:{userId:user.id,deletedAt:null}}})):[];
 if(customer)grants.push({id:'customer-grant',userId:user.id,role:{code:'CUSTOMER'},businessId:null,branchId:null,expiresAt:null});
 if(platform)grants.push({id:'platform-grant',userId:user.id,role:{code:'PLATFORM_ADMIN'},businessId:null,branchId:null,expiresAt:null});
 const ownerRead=async({where})=>profile&&profile.deletedAt===null&&(!where.id||where.id===profile.id)&&(!where.userId||where.userId===profile.userId)?profile:null;
 const tx={
  $executeRaw:async()=>0,$executeRawUnsafe:async()=>0,$queryRaw:async()=>[],
  user:{findUnique:async({where})=>where.googleSubject?user.googleSubject===where.googleSubject?user:null:user,findUniqueOrThrow:async()=>user,update:async({data})=>{state.updates.push(data);Object.assign(user,data);return user;},create:async({data})=>{state.updates.push(data);Object.assign(user,data);return user;}},
  userRole:{findMany:async()=>grants.filter(g=>!g.expiresAt||g.expiresAt>new Date()),findFirst:async()=>grants.find(g=>g.role.code==='BUSINESS_OWNER'&&!g.business.deletedAt&&(!g.expiresAt||g.expiresAt>new Date()))||null,create:async({data})=>{state.newGrant=data;const business=state.history.find(b=>b.id===data.businessId);grants.push({id:'new-grant-test',businessId:null,branchId:null,...data,role:{code:data.businessId?'BUSINESS_OWNER':'CUSTOMER'},expiresAt:null,...(business?{business:{deletedAt:business.deletedAt,owner:{userId:user.id,deletedAt:null}}}:{})});}},
  businessOwnerProfile:{findFirst:ownerRead,create:async()=>profile},
  customerProfile:{findFirst:async()=>customer?{id:'customer-test'}:null,create:async()=>{customer=true;return {id:'new-customer-test'};}},
  business:{count:async({where})=>state.history.filter(b=>b.ownerId===where.ownerId&&(!where.OR||where.OR.some(condition=>Object.hasOwn(condition,'deletedAt')?b.deletedAt===condition.deletedAt:condition.status?.notIn?!condition.status.notIn.includes(b.status):false))).length,create:async({data})=>{const business={id:'new-business-test',status:'DRAFT',deletedAt:null,...data};state.history.push(business);return business;}},
  role:{createMany:async()=>0,findUniqueOrThrow:async()=>({id:'role-test'})},
  auditLog:{create:async({data})=>{state.audit.push(data);}},
  userSession:{findFirst:async()=>({id:'session-test',user}),findUnique:async({select})=>select?{userId:user.id}:{id:'session-test',userId:user.id,user,revokedAt:null,expiresAt:new Date(Date.now()+60000),rotationVersion:0,refreshTokenHash:'old-refresh-hash'},create:async({data})=>{state.sessions.push(data);},update:async({data})=>{state.refreshes.push(data);}},
 };
 const prisma={client:{$transaction:async work=>work(tx),...tx}},tokens={signAccess:()=> 'test-access-token',newRefresh:()=>({token:'test-refresh-token',hash:'test-refresh-hash',expiresAt:new Date(Date.now()+60000)}),parseRefresh:()=>({sessionId:'session-test',version:0}),refreshHash:()=> 'old-refresh-hash'};
 const auth=new AuthService(prisma,tokens);auth.verifyPassword=async()=>true;
 return {state,tx,auth,business:new BusinessesService(prisma),actor:{userId:user.id,sessionId:'session-test',ownerId:profile?.id??null,customerId:customer?'customer-test':null,grants:[]},grants};
}

test('Google refuses automatic merge into an unverified local email without touching old credentials, sessions or data',async()=>{
 const f=fixture({owner:false,customer:true});
 await assert.rejects(f.auth.loginWithGoogle({sub:'google-test',email:f.state.user.email,name:'Victim',authoritative:true}),e=>e.getStatus()===409);
 assert.equal(f.state.user.googleSubject,null);assert.equal(f.state.user.passwordHash,'untrusted-original-password');assert.equal(f.state.user.isEmailVerified,false);
 assert.equal(f.state.sessions.length,0);assert.deepEqual(f.state.updates,[]);
});

test('verified local email may link; an already linked identity retains its existing customer role',async()=>{
 const f=fixture({owner:false,customer:true,verified:true});
 const result=await f.auth.loginWithGoogle({sub:'google-test',email:f.state.user.email,name:'Test',authoritative:true},'BUSINESS_OWNER');
 assert.equal(result.workspace,'CUSTOMER');assert.equal(f.state.user.googleSubject,'google-test');assert.equal(f.state.updates.length,1);assert.equal(f.state.sessions.length,1);
 const again=await f.auth.loginWithGoogle({sub:'google-test',email:f.state.user.email,name:'Test',authoritative:true},'BUSINESS_OWNER');assert.equal(again.workspace,'CUSTOMER');assert.equal(f.state.updates.length,1);
});

test('a brand-new Google customer still receives a new random credential and only a customer grant',async()=>{
 const f=fixture({owner:false,customer:false});f.tx.user.findUnique=async()=>null;
 const result=await f.auth.loginWithGoogle({sub:'google-new-test',email:f.state.user.email,name:'New customer',authoritative:true});
 assert.equal(result.workspace,'CUSTOMER');assert.equal(f.state.user.isEmailVerified,true);assert.equal(f.state.user.googleSubject,'google-new-test');
 assert.notEqual(f.state.user.passwordHash,'untrusted-original-password');assert.match(f.state.user.passwordHash,/^scrypt\$/);assert.equal(result.scopes.length,1);assert.equal(result.scopes[0].role,'CUSTOMER');
});

test('untrusted provider, conflicting subject and inactive user remain rejected',async()=>{
 for(const patch of [{authoritative:false},{sub:'different-google'}]){
  const f=fixture({owner:false,customer:true,verified:true,linked:patch.sub!==undefined});
  await assert.rejects(f.auth.loginWithGoogle({sub:'google-test',email:f.state.user.email,name:'Test',authoritative:true,...patch}),e=>e.getStatus()===409);
 }
 const f=fixture({owner:false,customer:true,linked:true});f.state.user.isActive=false;
 await assert.rejects(f.auth.loginWithGoogle({sub:'google-test',email:f.state.user.email,name:'Test',authoritative:true}),e=>e.getStatus()===401);
});

test('new owner and owner with only deleted DRAFT/REJECTED history can log in, refresh, load onboarding and create a replacement draft',async()=>{
 for(const history of [[],[{status:'DRAFT',deletedAt:new Date()}],[{status:'DRAFT',deletedAt:new Date()},{status:'REJECTED',deletedAt:new Date()}]]){
  const f=fixture({history});
  assert.equal(await canStartOwnerOnboarding(f.tx,f.actor.userId,f.actor.ownerId),true);
  const login=await f.auth.login({email:f.state.user.email,password:'test'});assert.equal(login.workspace,'SALON');assert.equal(login.onboardingRequired,true);assert.deepEqual(login.scopes,[]);
  const context=await f.auth.context(f.actor,'SALON');assert.equal(context.onboardingRequired,true);assert.deepEqual(context.scopes,[]);
  assert.equal((await f.auth.refresh('old-test-refresh')).accessToken,'test-access-token');
  const replacement=await f.business.create(f.actor,{name:'Replacement draft'});assert.equal(replacement.status,'DRAFT');assert.equal(f.state.newGrant.businessId,replacement.id);
  const restored=await f.auth.context(f.actor,'SALON');assert.equal(restored.onboardingRequired,false);assert.equal(restored.scopes.length,1);assert.equal(restored.scopes[0].businessId,replacement.id);
 }
});

test('missing/expired owner grant for a LIVE business never becomes onboarding access',async()=>{
 for(const status of ['DRAFT','REJECTED','PENDING','APPROVED'])for(const grant of [false,true]){
  const f=fixture({history:[{status}],grant,grantExpiresAt:new Date(Date.now()-1000)});
  assert.equal(await canStartOwnerOnboarding(f.tx,f.actor.userId,f.actor.ownerId),false);
  await assert.rejects(f.auth.login({email:f.state.user.email,password:'test'}),e=>e.getStatus()===403);
  await assert.rejects(f.auth.context(f.actor,'SALON'),e=>e.getStatus()===403);
  await assert.rejects(f.auth.refresh('old-test-refresh'),e=>e.getStatus()===401);
  await assert.rejects(f.business.create(f.actor,{name:'Unauthorized new draft'}),e=>e.getStatus()===403);
  assert.equal(f.state.history.length,1);assert.equal(f.state.sessions.length,0);
 }
});

test('deleted reviewed businesses retain the existing restricted policy; live owner grants still work',async()=>{
 for(const status of ['PENDING','APPROVED','SUSPENDED']){
  const f=fixture({history:[{status,deletedAt:new Date()}]});
  assert.equal(await canStartOwnerOnboarding(f.tx,f.actor.userId,f.actor.ownerId),false);
  await assert.rejects(f.auth.login({email:f.state.user.email,password:'test'}),e=>e.getStatus()===403);
  await assert.rejects(f.business.create(f.actor,{name:'Unexpected replacement'}),e=>e.getStatus()===403);
 }
 const f=fixture({history:[{status:'APPROVED'}]});
 const login=await f.auth.login({email:f.state.user.email,password:'test'});assert.equal(login.onboardingRequired,false);assert.equal(login.scopes[0].businessId,'business-0');
 assert.equal((await f.business.create(f.actor,{name:'Another legitimate draft'})).status,'DRAFT');
});

test('soft-deleted owner profile cannot use the onboarding exception',async()=>{
 const f=fixture({history:[{status:'DRAFT',deletedAt:new Date()}]});
 f.tx.businessOwnerProfile.findFirst=async()=>null;
 await assert.rejects(f.auth.context(f.actor,'SALON'),e=>e.getStatus()===403);
 await assert.rejects(f.business.create(f.actor,{name:'No owner profile'}),e=>e.getStatus()===403);
});

test('owner onboarding login ignores grants from other workspaces and restores normal salon access after creating a draft',async()=>{
 for(const roles of [{customer:true},{platform:true},{customer:true,platform:true}])for(const history of [[],[{status:'DRAFT',deletedAt:new Date()}],[{status:'REJECTED',deletedAt:new Date()}]]){
  const f=fixture({...roles,history});
  assert.equal(await canStartOwnerOnboarding(f.tx,f.actor.userId,f.actor.ownerId),true);
  const login=await f.auth.login({email:f.state.user.email,password:'test',workspace:'SALON'});
  assert.equal(login.workspace,'SALON');assert.equal(login.onboardingRequired,true);assert.deepEqual(login.scopes,[]);
  assert.equal(f.state.sessions.length,1);
  assert.equal((await f.auth.refresh('old-test-refresh')).accessToken,'test-access-token');
  const replacement=await f.business.create(f.actor,{name:'Replacement mixed-role draft'});
  assert.equal(replacement.status,'DRAFT');assert.equal(f.state.newGrant.businessId,replacement.id);
  const restored=await f.auth.context(f.actor,'SALON');assert.equal(restored.onboardingRequired,false);
  assert.deepEqual(restored.scopes.map(scope=>scope.role),['BUSINESS_OWNER']);assert.equal(restored.scopes[0].businessId,replacement.id);
 }
});

test('an existing mixed-role session can enter the empty SALON onboarding context without exposing customer or platform scopes',async()=>{
 for(const roles of [{customer:true},{platform:true},{customer:true,platform:true}]){
  const f=fixture({...roles,history:[{status:'DRAFT',deletedAt:new Date()},{status:'REJECTED',deletedAt:new Date()}]});
  const salon=await f.auth.context(f.actor,'SALON');
  assert.equal(salon.workspace,'SALON');assert.equal(salon.onboardingRequired,true);assert.deepEqual(salon.scopes,[]);
  assert.equal(f.state.sessions.length,0);assert.equal(f.state.history.length,2);assert.deepEqual(f.state.updates,[]);
 }
});

test('mixed-role onboarding keeps default workspace selection, other workspace scopes and refresh valid',async()=>{
 for(const roles of [{customer:true},{platform:true},{customer:true,platform:true}]){
  const f=fixture({...roles,history:[{status:'DRAFT',deletedAt:new Date()}]}),defaultWorkspace=roles.customer?'CUSTOMER':'PLATFORM';
  const login=await f.auth.login({email:f.state.user.email,password:'test'}),context=await f.auth.context(f.actor);
  for(const result of [login,context]){
   assert.equal(result.workspace,defaultWorkspace);assert.equal(result.onboardingRequired,false);
   assert.deepEqual(result.scopes.map(scope=>scope.role),[roles.customer?'CUSTOMER':'PLATFORM_ADMIN']);
  }
  if(roles.platform){const platform=await f.auth.context(f.actor,'PLATFORM');assert.equal(platform.onboardingRequired,false);assert.deepEqual(platform.scopes.map(scope=>scope.role),['PLATFORM_ADMIN']);}
  if(roles.customer){const customer=await f.auth.context(f.actor,'CUSTOMER');assert.equal(customer.onboardingRequired,false);assert.deepEqual(customer.scopes.map(scope=>scope.role),['CUSTOMER']);}
  assert.equal((await f.auth.refresh('old-test-refresh')).accessToken,'test-access-token');
 }
});

test('other workspace grants never turn revoked live-business access or deleted reviewed history into salon onboarding',async()=>{
 for(const roles of [{customer:true},{platform:true},{customer:true,platform:true}]){
  const cases=[...['DRAFT','REJECTED','PENDING','APPROVED'].flatMap(status=>[
   {history:[{status}],grant:false},{history:[{status}],grantExpiresAt:new Date(Date.now()-1000)},
  ]),...['PENDING','APPROVED','SUSPENDED'].map(status=>({history:[{status,deletedAt:new Date()}]})),{owner:false}];
  for(const scenario of cases){
   const f=fixture({...roles,...scenario});
   await assert.rejects(f.auth.login({email:f.state.user.email,password:'test',workspace:'SALON'}),e=>e.getStatus()===403);
   await assert.rejects(f.auth.context(f.actor,'SALON'),e=>e.getStatus()===403);
   await assert.rejects(f.business.create(f.actor,{name:'Unauthorized mixed-role draft'}),e=>e.getStatus()===403);
   assert.equal(f.state.sessions.length,0);assert.equal(f.state.history.length,scenario.history?.length??0);
   // A valid CUSTOMER/PLATFORM session remains renewable even when SALON is denied.
   assert.equal((await f.auth.refresh('old-test-refresh')).accessToken,'test-access-token');
  }
  const deleted=fixture({...roles,history:[{status:'DRAFT',deletedAt:new Date()}]});deleted.tx.businessOwnerProfile.findFirst=async()=>null;
  await assert.rejects(deleted.auth.login({email:deleted.state.user.email,password:'test',workspace:'SALON'}),e=>e.getStatus()===403);
  await assert.rejects(deleted.auth.context(deleted.actor,'SALON'),e=>e.getStatus()===403);
 }
});

test('mixed-role onboarding cannot bypass an explicitly requested business or branch scope',async()=>{
 for(const roles of [{customer:true},{platform:true},{customer:true,platform:true}])for(const selection of [
  {businessId:'11111111-1111-4111-8111-111111111111'},
  {branchId:'22222222-2222-4222-8222-222222222222'},
  {businessId:'11111111-1111-4111-8111-111111111111',branchId:'22222222-2222-4222-8222-222222222222'},
 ]){
  const f=fixture({...roles,history:[{status:'DRAFT',deletedAt:new Date()}]});
  await assert.rejects(f.auth.login({email:f.state.user.email,password:'test',workspace:'SALON',...selection}),e=>e.getStatus()===403);
  assert.equal(f.state.sessions.length,0);
 }
});

test('valid existing salon scopes remain normal access rather than onboarding for mixed-role accounts',async()=>{
 const owner=fixture({customer:true,platform:true,history:[{status:'APPROVED'}]});
 const login=await owner.auth.login({email:owner.state.user.email,password:'test',workspace:'SALON'}),context=await owner.auth.context(owner.actor,'SALON');
 for(const result of [login,context]){assert.equal(result.onboardingRequired,false);assert.deepEqual(result.scopes.map(scope=>scope.role),['BUSINESS_OWNER']);assert.equal(result.scopes[0].businessId,'business-0');}
 const receptionist=fixture({customer:true,history:[{status:'DRAFT',deletedAt:new Date()}]});
 receptionist.grants.push({id:'receptionist-grant',userId:receptionist.state.user.id,role:{code:'RECEPTIONIST'},businessId:'other-business',branchId:'other-branch',expiresAt:null,business:{deletedAt:null},branch:{businessId:'other-business',deletedAt:null}});
 const reception=await receptionist.auth.context(receptionist.actor,'SALON');assert.equal(reception.onboardingRequired,false);assert.deepEqual(reception.scopes.map(scope=>scope.role),['RECEPTIONIST']);assert.equal(reception.scopes[0].branchId,'other-branch');
});
