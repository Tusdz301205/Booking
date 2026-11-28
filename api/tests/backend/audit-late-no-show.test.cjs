const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {randomUUID}=require('node:crypto');

// Actual source modules, in-memory transactions and a fixed clock only. This
// suite does not load the app/.env, start Prisma or contact any external service.
const NOW=Date.parse('2026-10-27T10:00:00.000Z');
class Clock extends Date{constructor(...args){super(...(args.length?args:[NOW]));}static now(){return NOW;}}
function modules(){
 const cache=new Map(),directory=path.resolve(__dirname,'../../src/bookings');
 function load(name){
  if(cache.has(name))return cache.get(name);
  const filename=path.join(directory,name.replace(/\.js$/,'.ts'));
  const output=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023,experimentalDecorators:true}}).outputText;
  const mod={exports:{}};cache.set(name,mod.exports);
  vm.runInNewContext(output,{module:mod,exports:mod.exports,Date:Clock,Number,Set,process:{env:{DIRECT_DEPOSIT_ENABLED:'false'}},require:id=>{
   if(id.includes('prisma.service'))return {};
   if(id.includes('generated/prisma/client'))return {Prisma:{sql:(strings,...values)=>({strings,values}),join:values=>values}};
   if(id.includes('branch-policy.service'))return {DEFAULT_POLICY:{noShowGraceMinutes:15,earlyCheckInMinutes:30}};
   if(id.startsWith('./'))return load(path.posix.join(path.posix.dirname(name),id));
   if(id.startsWith('../payments/'))return load(id);
   return require(id);
  }});
  return mod.exports;
 }
 return {policy:load('customer-booking-policy.js'),transitions:load('booking-transitions.service.js')};
}
const {policy,transitions}=modules(),plain=value=>JSON.parse(JSON.stringify(value));

function harness({late=true,status='NO_SHOW',requestStatus='EXPIRED',requestExpires=NOW-60000}={}){
 const ids={booking:randomUUID(),customer:randomUUID(),customerUser:randomUUID(),owner:randomUUID(),session:randomUUID(),business:randomUUID(),branch:randomUUID(),request:randomUUID(),event:randomUUID()};
 const state={booking:{id:ids.booking,customerId:ids.customer,branchId:ids.branch,status,version:3,startAt:new Date(NOW-3600000),pendingExpiresAt:null},
  request:{id:ids.request,bookingId:ids.booking,requestType:'CANCEL',status:requestStatus,expiresAt:new Date(requestExpires),version:0},
  events:late?[{id:ids.event,bookingId:ids.booking,customerId:ids.customer,businessId:ids.business,type:'LATE_CANCELLATION',points:1,occurredAt:new Date(NOW-4000000),voidedAt:null,sourceRequestId:ids.request}]:[],audits:[],outbox:[],histories:[],restriction:null};
 const calls={raw:[],unsafe:[],eventReads:[],eventCreates:0,restrictionReads:0,restrictionWrites:0,bookingUpdates:0,transactions:[]};
 const controls={authorized:true,session:true,tenant:true,noShowGraceMinutes:15,retry:0};
 const tx={
  bookingDeposit:{findUnique:async()=>null},
  $executeRawUnsafe:async sql=>{calls.unsafe.push(sql);return 0;},
  $executeRaw:async()=>0,
  $queryRaw:async(strings,...values)=>{
   const sql=Array.isArray(strings)?strings.join('?'):String(strings);calls.raw.push(sql);
   if(sql.includes('WITH expired AS')){
    if(state.request.status==='PENDING'){state.request.status='EXPIRED';state.request.version++;}
    return [{count:1,auditCount:1,outboxCount:1}];
   }
   return [];
  },
  booking:{
   findUnique:async({select,include})=>select?{customerId:ids.customer,branchId:ids.branch,customer:{userId:ids.customerUser},branch:{businessId:ids.business}}:
    {...state.booking,...(include?{branch:{businessId:ids.business}}:{})},
   update:async({data})=>{calls.bookingUpdates++;state.booking={...state.booking,...data,version:state.booking.version+data.version.increment};return {id:ids.booking,status:state.booking.status,version:state.booking.version};}
  },
  branchBookingPolicy:{findUnique:async()=>({noShowGraceMinutes:controls.noShowGraceMinutes})},
  bookingViolationEvent:{
   findFirst:async args=>{calls.eventReads.push(args);const event=state.events.find(row=>row.bookingId===args.where.bookingId&&!row.voidedAt);return event?{...event,sourceRequest:event.sourceRequestId===state.request?.id?state.request:null}:null;},
   create:async({data})=>{calls.eventCreates++;const event={id:randomUUID(),...data};state.events.push(event);return {id:event.id};}
  },
  customerBookingPolicy:{findUnique:async()=>{calls.restrictionReads++;return state.restriction;},upsert:async args=>{calls.restrictionWrites++;return args.create;},delete:async()=>{calls.restrictionWrites++;}},
  auditLog:{create:async({data})=>{state.audits.push(data);return data;}},
  notificationOutbox:{create:async({data})=>{state.outbox.push(data);return data;}},
  bookingStatusHistory:{create:async({data})=>{state.histories.push(data);return data;}},
  bookingService:{findMany:async()=>[{staffId:randomUUID()}]},
  branch:{findFirst:async()=>controls.tenant?{id:ids.branch,businessId:ids.business,business:{owner:{userId:ids.owner,deletedAt:null}}}:null},
  userSession:{findFirst:async()=>controls.session?{id:ids.session}:null},
  userRole:{findFirst:async({where})=>controls.authorized&&where.role.code==='BUSINESS_OWNER'?{id:randomUUID()}:null}
 };
 const prisma={client:{$transaction:async(work,options)=>{
  calls.transactions.push(options);if(controls.retry-->0)throw Object.assign(Error('mock serialization retry'),{code:'P2034'});
  const snapshot=structuredClone(state);
  try{return await work(tx);}catch(error){for(const key of Object.keys(state))state[key]=snapshot[key];throw error;}
 }}};
 const service=new transitions.BookingTransitionsService(prisma),actor={userId:ids.owner,sessionId:ids.session};
 return {ids,state,calls,controls,tx,record:()=>policy.recordNoShowViolation(tx,ids.booking,ids.owner,new Date(NOW)),transition:(version=3)=>service.transition(actor,ids.booking,'NO_SHOW',version)};
}

test('expired late cancellation retains the original one-point event and does not add/replay a no-show penalty',async()=>{
 for(const requestStatus of ['EXPIRED','PENDING']){
  const h=harness({requestStatus,requestExpires:NOW}),before=plain(h.state.events);
  assert.equal((await h.record()).id,h.ids.event);assert.deepEqual(plain(h.state.events),before);
  assert.equal(h.calls.eventCreates,0);assert.equal(h.calls.restrictionReads,0);assert.equal(h.calls.restrictionWrites,0);assert.equal(h.state.audits.length,0);
  assert.equal(h.calls.eventReads[0].where.bookingId,h.ids.booking);assert.equal(h.calls.eventReads[0].where.voidedAt,null);
 }
});

test('unexpired, unrelated or missing cancellation evidence still cannot override an effective violation',async()=>{
 const cases=[h=>{h.state.request.status='PENDING';h.state.request.expiresAt=new Date(NOW+1);},h=>h.state.request.status='REJECTED',h=>h.state.request.status='APPROVED',h=>h.state.request.requestType='RESCHEDULE',h=>h.state.request.bookingId=randomUUID(),h=>h.state.events[0].sourceRequestId=null];
 for(const change of cases){const h=harness();change(h);await assert.rejects(h.record(),error=>error.getStatus()===409);assert.equal(h.calls.eventCreates,0);assert.equal(h.calls.restrictionReads,0);}
});

test('ordinary absence creates the existing two-point no-show event and duplicate recording is idempotent',async()=>{
 const h=harness({late:false}),first=await h.record();assert.equal(h.state.events.length,1);assert.equal(h.state.events[0].type,'NO_SHOW');assert.equal(h.state.events[0].points,2);assert.equal(h.state.audits[0].action,'BOOKING_VIOLATION_RECORDED');assert.equal(h.calls.restrictionReads,1);
 assert.equal((await h.record()).id,first.id);assert.equal(h.calls.eventCreates,1);assert.equal(h.state.audits.length,1);assert.equal(h.calls.restrictionReads,1);
 const voided=harness();voided.state.events[0].voidedAt=new Date(NOW-1);await voided.record();assert.equal(voided.state.events.length,2);assert.equal(voided.state.events[1].type,'NO_SHOW');assert.equal(voided.state.events[1].points,2);
});

test('an existing late event does not bypass the effective status or no-show grace period',async()=>{
 for(const change of [h=>h.state.booking.status='CONFIRMED',h=>h.state.booking.startAt=new Date(NOW-60000),h=>h.controls.noShowGraceMinutes=120]){
  const h=harness();change(h);await assert.rejects(h.record(),error=>error.getStatus()===409);assert.equal(h.calls.eventReads.length,0);assert.equal(h.calls.eventCreates,0);
 }
});

test('salon transition records actual absence/version/history/outbox and expires a due pending request without a second penalty',async()=>{
 const h=harness({status:'CONFIRMED',requestStatus:'PENDING'}),original=plain(h.state.events);
 assert.deepEqual(plain(await h.transition()),{id:h.ids.booking,status:'NO_SHOW',version:4});assert.deepEqual(plain(h.state.events),original);
 assert.equal(h.state.request.status,'EXPIRED');assert.equal(h.state.request.version,1);assert.equal(h.state.histories.length,1);assert.equal(h.state.histories[0].fromStatus,'CONFIRMED');assert.equal(h.state.histories[0].toStatus,'NO_SHOW');assert.equal(h.state.audits.length,1);assert.equal(h.state.audits[0].action,'BOOKING_NO_SHOW');assert.equal(h.state.outbox.length,1);assert.equal(h.state.outbox[0].eventType,'BOOKING_NO_SHOW');assert.equal(h.calls.eventCreates,0);assert.equal(h.calls.restrictionReads,0);
 assert.equal(h.calls.transactions[0].isolationLevel,'Serializable');assert.ok(h.calls.raw.some(sql=>sql.includes('customer_profiles')&&sql.includes('FOR UPDATE')));assert.ok(h.calls.raw.some(sql=>sql.includes('bookings WHERE')&&sql.includes('FOR UPDATE')));
});

test('salon transition preserves version, session, tenant, role and grace guards with rollback on failure',async()=>{
 for(const [change,version,status]of [[h=>{},2,409],[h=>h.state.booking.status='CHECKED_IN',3,409],[h=>h.controls.session=false,3,401],[h=>h.controls.tenant=false,3,404],[h=>h.controls.authorized=false,3,403],[h=>h.state.booking.startAt=new Date(NOW-60000),3,409],[h=>h.state.request.expiresAt=new Date(NOW+1),3,409]]){
  const h=harness({status:'CONFIRMED',requestStatus:'PENDING'});change(h);const before=plain(h.state);await assert.rejects(h.transition(version),error=>error.getStatus()===status);assert.deepEqual(plain(h.state),before);assert.equal(h.state.histories.length,0);assert.equal(h.state.outbox.length,0);
 }
});

test('serialization retry and duplicate commands retain a single transition and the original late event',async()=>{
 const h=harness({status:'CONFIRMED'});h.controls.retry=1;assert.equal((await h.transition()).version,4);assert.equal(h.calls.transactions.length,2);
 await assert.rejects(h.transition(3),error=>error.getStatus()===409);await assert.rejects(h.transition(4),error=>error.getStatus()===409);
 assert.equal(h.state.events.length,1);assert.equal(h.state.events[0].type,'LATE_CANCELLATION');assert.equal(h.state.events[0].points,1);assert.equal(h.state.outbox.length,1);assert.equal(h.state.histories.length,1);assert.equal(h.calls.eventCreates,0);
});
