const {test}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
require('reflect-metadata');

// Actual notification sources with in-memory transactions only: no app, env,
// database, delivery worker timer or external mail service is started.
function sources(){
 const cache=new Map();
 function load(name){
  if(cache.has(name))return cache.get(name);
  const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../../src/notifications',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023,experimentalDecorators:true}}).outputText;
  const mod={exports:{}};cache.set(name,mod.exports);
  vm.runInNewContext(code,{module:mod,exports:mod.exports,Date,Map,Set,process:{env:{PUSH_ENABLED:'false'}},require:id=>{
   if(id.startsWith('../waitlist/'))return load(id.replace(/\.js$/,''));
   if(id.startsWith('./'))return load(id.slice(2).replace(/\.js$/,''));
   if(id.includes('prisma.service'))return {};
   if(id.includes('media-access'))return {requireMediaSession:async()=>{}};
   if(id.includes('customer-access'))return {lockSelf:async()=>{}};
   if(id.includes('booking-db-errors'))return {classifyBookingDatabaseFailure:()=>null};
   return require(id);
  }});
  return mod.exports;
 }
 return {template:load('notification-template'),helper:load('branch-change-notification'),outbox:load('outbox.service'),inbox:load('notifications.service')};
}
const {template,helper,outbox,inbox}=sources(),plain=value=>JSON.parse(JSON.stringify(value));
function harness(type='BRANCH_CHANGE_SUBMITTED'){
 const ids={request:randomUUID(),branch:randomUUID(),owner:randomUUID(),outbox:randomUUID(),notification:randomUUID()},calls={source:[],event:[],created:[],updated:[]};
 const event={id:ids.outbox,status:'PROCESSING',attempts:1,lockedUntil:new Date(Date.now()+60000),eventType:type,aggregateId:ids.request,userId:ids.owner,dedupeKey:'branch-change:'+ids.request+':0:'+type,bookingId:null,changeRequestId:null};
 let ownerMatches=true,stored=null;
 const tx={
  $queryRaw:async()=>[], $executeRawUnsafe:async()=>0,
  branchChangeRequest:{findMany:async args=>{calls.source.push(args);return ownerMatches?[{id:ids.request,branchId:ids.branch}]:[];}},
  notificationOutbox:{findUnique:async args=>{calls.event.push(args);return {...event};},update:async args=>{calls.updated.push(args);Object.assign(event,args.data);return event;}},
  notification:{findUnique:async()=>stored,create:async({data})=>{calls.created.push(data);stored={id:ids.notification,...data};return stored;},
   count:async()=>1,findMany:async()=>[{id:ids.notification,type,title:'Server title',body:'Server body',readAt:null,createdAt:new Date(),bookingId:null,changeRequestId:null,notification_outbox_notification:{eventType:type,aggregateId:ids.request}}]},
 };
 const client={$transaction:async work=>work(tx)};
 return {ids,event,tx,calls,claim:()=>({id:ids.outbox,attempts:event.attempts,lockedUntil:event.lockedUntil}),foreign:()=>ownerMatches=false,
  deliver:()=>new outbox.OutboxService({client}).deliver({id:ids.outbox,attempts:event.attempts,lockedUntil:event.lockedUntil}),
  list:()=>new inbox.NotificationsService({client}).list({userId:ids.owner},{page:1,limit:20,state:'all'})};
}

test('branch change templates are server-owned and ignore arbitrary payload text, notes and URLs',()=>{
 for(const eventType of ['BRANCH_CHANGE_SUBMITTED','BRANCH_CHANGE_REVIEWED','BRANCH_CHANGE_WITHDRAWN']){
  const h=harness(eventType),result=template.notificationTemplate({...h.event,payload:{title:'UNTRUSTED',body:'PRIVATE',url:'https://example.invalid',reviewNote:'SECRET'}});
  assert.equal(result.type,eventType);assert.doesNotMatch(JSON.stringify(result),/UNTRUSTED|PRIVATE|SECRET|https:/);
 }
 assert.throws(()=>template.notificationTemplate({...harness().event,bookingId:randomUUID(),payload:null}),template.InvalidNotificationEvent);
});

test('branch change targets come from request/recipient relations, not payload branch IDs',async()=>{
 const h=harness(),targets=await helper.branchChangeNotificationTargets(h.tx,[h.event],h.ids.owner);
 assert.deepEqual(plain(targets.get(h.ids.request)),{kind:'BRANCH',id:h.ids.branch});
 assert.deepEqual(plain(h.calls.source[0]),{where:{id:{in:[h.ids.request]},branch:{business:{owner:{userId:h.ids.owner}}}},select:{id:true,branchId:true}});
 h.foreign();assert.equal((await helper.branchChangeNotificationTargets(h.tx,[h.event],h.ids.owner)).size,0);
 assert.equal((await helper.branchChangeNotificationTargets({},[{eventType:'BOOKING_CONFIRMED',aggregateId:randomUUID()}],h.ids.owner)).size,0);
});

test('outbox delivers each new event with verified source, retains lease/dedupe rules and never selects private payload',async()=>{
 for(const type of ['BRANCH_CHANGE_SUBMITTED','BRANCH_CHANGE_REVIEWED','BRANCH_CHANGE_WITHDRAWN']){
  const h=harness(type);assert.equal(await h.deliver(),true);assert.equal(h.calls.created.length,1);assert.equal(h.event.status,'DELIVERED');assert.equal(h.calls.event[0].select.payload,undefined);
  h.event.status='PROCESSING';h.event.attempts++;h.event.lockedUntil=new Date(Date.now()+60000);
  assert.equal(await h.deliver(),true);assert.equal(h.calls.created.length,1);
 }
 const foreign=harness();foreign.foreign();await assert.rejects(foreign.deliver(),template.InvalidNotificationEvent);assert.equal(foreign.calls.created.length,0);assert.equal(foreign.calls.updated.length,0);
 const stale=harness();stale.event.lockedUntil=new Date(Date.now()-1);assert.equal(await stale.deliver(),false);assert.equal(stale.calls.source.length,0);assert.equal(stale.calls.created.length,0);
});

test('inbox exposes a compatible branch target only to the related owner and strips internal outbox data',async()=>{
 const h=harness(),result=await h.list();assert.deepEqual(plain(result.items[0].target),{kind:'BRANCH',id:h.ids.branch});assert.equal(result.items[0].notification_outbox_notification,undefined);
 h.foreign();assert.equal((await h.list()).items[0].target,null);
});
