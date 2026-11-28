const {test}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const path=require('node:path'),vm=require('node:vm'),{build}=require('esbuild');

async function targetHarness(workspace='CUSTOMER'){
 const userId=randomUUID(),sessionId=randomUUID(),businessId=workspace==='SALON'?randomUUID():null;
 const state={user:{id:userId,sessionId,workspace},contextRevision:0,activeContext:()=>({tenantId:businessId,branchId:null}),can:()=>true},calls=[];
 let generation=1;
 const api=Object.fromEntries(['bookingsApi','changeRequestsApi','businessApi','branchesApi'].map(name=>[name,{getById:id=>new Promise((resolve,reject)=>calls.push({name,id,resolve,reject}))}]));
 const built=await build({entryPoints:[path.resolve(__dirname,'../src/utils/notificationTarget.js')],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'notification-test-mocks',setup(b){b.onResolve({filter:/\/apiClient$/},()=>({path:'test-api',external:true}));b.onResolve({filter:/\/authStore$/},()=>({path:'test-auth',external:true}));b.onResolve({filter:/\/sessionGeneration$/},()=>({path:'test-generation',external:true}));}}]});
 const module={exports:{}};vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,URLSearchParams,require:id=>id==='test-api'?api:id==='test-auth'?{useAuthStore:{getState:()=>state}}:{captureSessionGeneration:()=>generation,isSessionGenerationCurrent:value=>value===generation}});
 return {state,calls,businessId,resolve:module.exports.resolveNotificationTarget,stale:()=>generation++};
}

test('customer notification targets require protected ownership reads and matching booking/request identities',async()=>{
 const h=await targetHarness(),bookingId=randomUUID(),requestId=randomUUID();
 let pending=h.resolve({bookingId,target:{kind:'BOOKING',id:bookingId}});assert.equal(h.calls[0].name,'bookingsApi');h.calls[0].resolve({id:bookingId});assert.equal((await pending).href,'/customer/bookings?bookingId='+bookingId);
 pending=h.resolve({bookingId,target:{kind:'CHANGE_REQUEST',id:requestId,bookingId}});h.calls[1].resolve({id:requestId,bookingId,booking:{id:bookingId}});assert.equal((await pending).href,'/customer/bookings?bookingId='+bookingId);
 pending=h.resolve({bookingId,target:{kind:'CHANGE_REQUEST',id:requestId,bookingId}});h.calls[2].resolve({id:requestId,bookingId:randomUUID(),booking:{id:bookingId}});await assert.rejects(pending,/Không thể mở/);
 const foreign=h.resolve({target:{kind:'BOOKING',id:randomUUID()}});h.calls[3].reject(Object.assign(Error('Not found'),{status:404}));await assert.rejects(foreign,/Not found/);
 for(const kind of ['BUSINESS','BRANCH','UNTRUSTED'])await assert.rejects(h.resolve({target:{kind,id:randomUUID()}}),/Không thể mở/);
 assert.equal(h.calls.length,4);
});

test('stale customer notification reads cannot produce a navigation target',async()=>{
 for(const invalidate of [h=>h.stale(),h=>h.state.user.sessionId=randomUUID(),h=>h.state.contextRevision++]){
  const h=await targetHarness(),id=randomUUID(),pending=h.resolve({target:{kind:'BOOKING',id}});invalidate(h);h.calls[0].resolve({id});await assert.rejects(pending,/Không thể mở/);
 }
});

test('existing salon notification branch and tenant verification remains enforced',async()=>{
 const h=await targetHarness('SALON'),id=randomUUID(),branchId=randomUUID();
 let pending=h.resolve({target:{kind:'BOOKING',id}});h.calls[0].resolve({id,branch:{id:branchId,business:{id:h.businessId}}});assert.equal((await pending).href,`/salon/appointments?businessId=${h.businessId}&branchId=${branchId}&bookingId=${id}`);
 pending=h.resolve({target:{kind:'BOOKING',id}});h.calls[1].resolve({id,branch:{id:branchId,business:{id:randomUUID()}}});await assert.rejects(pending,/Chọn doanh nghiệp/);
});
