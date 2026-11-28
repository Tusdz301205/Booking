const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript'),{randomUUID}=require('node:crypto');
require('reflect-metadata');
// Source modules and in-memory transaction/storage models only. No app, .env,
// database connection, migration, SMTP or Google request is created here.
const NOW=Date.parse('2026-10-27T10:00:00.000Z');
class Clock extends Date{constructor(...args){super(...(args.length?args:[NOW]));}static now(){return NOW;}}
const DbNull={databaseNull:true},plain=value=>JSON.parse(JSON.stringify(value));
function sourceModules(){
 const cache=new Map(),root=path.resolve(__dirname,'../../src');
 const source=(name)=>{
  const filename=path.resolve(root,name);if(cache.has(filename))return cache.get(filename).exports;
  const module={exports:{}};cache.set(filename,module);
  const js=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2023,module:ts.ModuleKind.CommonJS,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText;
  vm.runInNewContext(js,{module,exports:module.exports,Date:Clock,Reflect,Set,Number,require:id=>{
   if(id.includes('generated/prisma/client'))return {Prisma:{DbNull,...require('./source-authority.cjs').Prisma}};
   if(id.includes('prisma.service'))return {PrismaService:class{}};
   if(id.includes('media/media-access'))return {requireMediaSession:async(tx,actor,now=new Clock())=>{if(!await tx.userSession.findFirst({where:{id:actor.sessionId,userId:actor.userId,revokedAt:null,expiresAt:{gt:now},user:{isActive:true,deletedAt:null}}}))throw new(require('@nestjs/common').UnauthorizedException)('Invalid session');}};
   if(id.startsWith('.'))return source(path.relative(root,path.resolve(path.dirname(filename),id.replace(/\.js$/,'.ts'))));
   return require(id);
  }});
  return module.exports;
 };
 return {service:source('branches/branch-changes.service.ts'),controller:source('branches/branch-changes.controller.ts'),branches:source('branches/branches.service.ts')};
}
const modules=sourceModules();
function harness(){
 const ids=Object.fromEntries(['branch','business','owner','admin','session','district','ward','media','oldMedia'].map(key=>[key,randomUUID()]));
 const branch={id:ids.branch,name:'Test branch',address:'Old approved address',wardId:null,districtId:ids.district,registrationType:'BUSINESS_LOCATION',status:'APPROVED',deletedAt:null,businessId:ids.business,business:{id:ids.business,name:'Test business',status:'APPROVED',deletedAt:null,owner:{userId:ids.owner,deletedAt:null}}};
 const state={branch,requests:[],bookings:[],documents:[{id:randomUUID(),createdAt:new Date(NOW-86400000),branchId:ids.branch,documentType:'BRANCH_REGISTRATION',mediaId:ids.oldMedia,status:'APPROVED'}],media:{id:ids.media,purpose:'LEGAL_DOCUMENT',visibility:'PRIVATE',mimeType:'application/pdf',deletedAt:null,businessId:ids.business,branchId:ids.branch},audits:[],outbox:[]};
 const controls={session:true,owner:true,admin:true,parent:true,region:true,retries:0,failOutbox:false,expireAfterReads:Infinity};
 const calls={raw:[],transactions:[],sessionReads:0,updates:0,bookingWrites:0,mediaReads:[],requestWrites:0};
 const isActive=b=>b.status==='CHECKED_IN'||b.status==='CONFIRMED'||b.status==='PENDING'&&+b.pendingExpiresAt>NOW;
 const tx={
  $queryRaw:async(strings,...values)=>{calls.raw.push({sql:(strings.strings??strings).join('?'),values});return [];},$executeRaw:async(strings,...values)=>{calls.raw.push({sql:strings.join('?'),values});return 0;},$executeRawUnsafe:async()=>0,
  userSession:{findFirst:async()=>++calls.sessionReads<controls.expireAfterReads&&controls.session?{id:ids.session}:null},
  userRole:{findFirst:async({where})=>where.role.code==='PLATFORM_ADMIN'?controls.admin&&where.userId===ids.admin?{id:randomUUID()}:null:controls.owner&&where.userId===ids.owner&&where.businessId===ids.business&&where.branchId===null?{id:randomUUID()}:null},
  branch:{findUnique:async()=>({businessId:ids.business}),findFirst:async({where})=>state.branch.deletedAt||state.branch.business.deletedAt||!controls.parent||where.business?.owner&&(where.business.owner.userId!==state.branch.business.owner.userId||state.branch.business.owner.deletedAt)?null:state.branch,
   update:async({data})=>{calls.updates++;state.branch={...state.branch,...data};return state.branch;}},
  ward:{findFirst:async()=>controls.region?{id:ids.ward}:null},district:{findFirst:async()=>controls.region?{id:ids.district}:null},
  mediaFile:{findFirst:async({where})=>{calls.mediaReads.push(where);return Object.entries(where).every(([key,value])=>state.media[key]===value)?{id:ids.media}:null;}},
  branchChangeRequest:{
   findFirst:async({where})=>state.requests.find(row=>(!where.id||where.id===row.id)&&(!where.branchId||where.branchId===row.branchId)&&(!where.status||where.status===row.status))??null,
   findUnique:async({where,select})=>{const row=state.requests.find(row=>row.id===where.id);return row?(select?{branchId:row.branchId}:row):null;},
   count:async({where})=>state.requests.filter(row=>(!where.branchId||row.branchId===where.branchId)&&(!where.status||row.status===where.status)).length,
   findMany:async({where,skip=0,take=20})=>state.requests.filter(row=>(!where.branchId||row.branchId===where.branchId)&&(!where.status||row.status===where.status)).slice(skip,skip+take),
   create:async({data})=>{calls.requestWrites++;const request={id:randomUUID(),status:'PENDING',version:0,submittedAt:new Date(NOW),reviewedAt:null,reviewedById:null,reviewNote:null,appliedAt:null,...data};state.requests.push(request);return request;},
   update:async({where,data})=>{calls.requestWrites++;const index=state.requests.findIndex(row=>row.id===where.id),before=state.requests[index];const request={...before,...data,version:before.version+data.version.increment};state.requests[index]=request;return request;}
  },
  booking:{count:async({where})=>where.branchLocationSnapshot?state.bookings.filter(row=>row.branchLocationSnapshot==null).length:state.bookings.filter(isActive).length,findMany:async({take})=>state.bookings.filter(isActive).slice(0,take)},
  branchDocument:{findUnique:async()=>state.documents[0]??null,delete:async({where})=>{const index=state.documents.findIndex(row=>row.id===where.id);return state.documents.splice(index,1)[0];},create:async({data})=>{state.documents.push(data);return data;},update:async()=>{throw Error('Frozen SQL forbids UPDATE media_id');},upsert:async()=>{throw Error('Frozen SQL forbids UPSERT media_id');}},
  auditLog:{create:async({data})=>{state.audits.push(data);return data;}},notificationOutbox:{create:async({data})=>{if(controls.failOutbox)throw Error('Mock outbox failure');state.outbox.push(data);return data;}}
 };
 const client={...tx,$transaction:async(work,options)=>{calls.transactions.push(options);if(controls.failure)throw controls.failure;if(controls.retries-->0)throw Object.assign(Error('Mock serialization'),{code:'P2034'});const before=structuredClone(state);try{return await work(tx);}catch(error){for(const key of Object.keys(state))state[key]=before[key];throw error;}}};
 const service=new modules.service.BranchChangesService({client}),owner={userId:ids.owner,sessionId:ids.session},admin={userId:ids.admin,sessionId:ids.session};
 const body={address:'New proposed address',wardId:ids.ward,districtId:null,registrationType:'ENTERPRISE_BRANCH',mediaId:ids.media,reason:'Test only reason'};
 const request=()=>service.create(owner,ids.branch,body),review=(id,decision='APPROVE',expectedVersion=0,note)=>service.review(admin,id,{decision,expectedVersion,...(note?{note}:{})});
 return {ids,state,controls,calls,tx,client,service,owner,admin,body,request,review};
}

test('submission stores a separate request/evidence and keeps approved live branch, old document and bookings unchanged',async()=>{
 const h=harness(),before=plain(h.state.branch),documents=plain(h.state.documents),result=await h.request();
 assert.deepEqual(plain(h.state.branch),before);assert.deepEqual(plain(h.state.documents),documents);assert.equal(result.status,'PENDING');assert.equal(result.baseSnapshot.address,'Old approved address');assert.equal(result.proposedSnapshot.address,h.body.address);assert.equal(result.mediaId,h.ids.media);assert.equal(result.previousMediaId,h.ids.oldMedia);assert.equal(result.impact.changesLocation,true);assert.equal(h.calls.updates,0);assert.equal(h.state.outbox[0].eventType,'BRANCH_CHANGE_SUBMITTED');assert.equal(h.state.outbox[0].aggregateId,result.id);
 assert.match(h.state.outbox[0].dedupeKey,new RegExp(result.id+':0:BRANCH_CHANGE_SUBMITTED:'));
 await assert.rejects(h.request(),e=>e.getStatus()===409&&e.getResponse().code==='BRANCH_CHANGE_PENDING');assert.equal(h.state.requests.length,1);
 const locks=h.calls.raw.map(row=>row.sql);assert.ok(locks.findIndex(sql=>sql.includes('UPDATE businesses'))<locks.findIndex(sql=>sql.includes('FROM branches')));assert.equal(h.calls.transactions[0].isolationLevel,'Serializable');
});

test('submission rejects invalid session/grant/parent/region/evidence and unchanged requests without persisting side effects',async()=>{
 for(const [change,status]of [[h=>h.controls.session=false,401],[h=>h.controls.owner=false,404],[h=>h.state.branch.status='DRAFT',409],[h=>h.state.branch.business.status='REJECTED',409],[h=>h.controls.region=false,400],[h=>h.state.media.visibility='PUBLIC',409],[h=>h.state.media.branchId=randomUUID(),409],[h=>h.state.media.businessId=randomUUID(),409],[h=>h.state.media.mimeType='image/png',409],[h=>h.state.media.deletedAt=new Date(NOW),409],[h=>Object.assign(h.body,{address:h.state.branch.address,wardId:null,districtId:h.ids.district,registrationType:h.state.branch.registrationType}),400]]){
  const h=harness();change(h);await assert.rejects(h.request(),e=>e.getStatus()===status);assert.equal(h.state.requests.length,0);assert.equal(h.calls.updates,0);assert.equal(h.state.audits.length,0);assert.equal(h.state.outbox.length,0);
 }
});

test('rejection and withdrawal preserve approved information/evidence and prevent stale repeat decisions',async()=>{
 for(const action of ['reject','withdraw']){
  const h=harness(),request=await h.request(),before=plain(h.state.branch),docs=plain(h.state.documents);
  if(action==='reject')await assert.rejects(h.review(request.id,'REJECT'),e=>e.getStatus()===400);
  const result=action==='reject'?await h.review(request.id,'REJECT',0,'Not supported by evidence'):await h.service.withdraw(h.owner,h.ids.branch,request.id,0);
  assert.equal(result.status,action==='reject'?'REJECTED':'WITHDRAWN');assert.equal(result.version,1);assert.equal(result.appliedAt,null);assert.deepEqual(plain(h.state.branch),before);assert.deepEqual(plain(h.state.documents),docs);
  await assert.rejects(h.review(request.id),e=>e.getStatus()===409);assert.equal(h.state.outbox.length,2);
 }
 const h=harness(),request=await h.request();await assert.rejects(h.service.withdraw(h.owner,h.ids.branch,request.id,1),e=>e.getStatus()===409);assert.equal(h.state.requests[0].status,'PENDING');
});

test('location approval is blocked by unresolved or held bookings and reports bounded impact without changing anything',async()=>{
 for(const booking of [{status:'CONFIRMED',startAt:new Date(NOW+3600000)},{status:'CONFIRMED',startAt:new Date(NOW-3600000)},{status:'CHECKED_IN',startAt:new Date(NOW-3600000)},{status:'PENDING',pendingExpiresAt:new Date(NOW+1)}]){
  const h=harness(),request=await h.request();h.state.bookings.push({id:randomUUID(),bookingCode:'BB-TEST',branchLocationSnapshot:{address:'Old approved address'},...booking});const before=plain(h.state);
  const error=await h.review(request.id).then(()=>assert.fail('must block'),error=>error);assert.equal(error.getStatus(),409);assert.equal(error.getResponse().code,'BRANCH_CHANGE_ACTIVE_BOOKINGS');assert.equal(error.getResponse().impact.activeBookings,1);assert.deepEqual(plain(h.state),before);assert.equal(h.calls.updates,0);
 }
 const h=harness(),request=await h.request();h.state.bookings=Array.from({length:25},()=>({id:randomUUID(),status:'CONFIRMED',branchLocationSnapshot:{address:'Old'}}));const detail=await h.service.detailAdmin(h.admin,request.id);assert.equal(detail.impact.activeBookings,25);assert.equal(detail.impact.items.length,20);assert.equal(detail.impact.truncated,true);
});

test('legacy snapshot absence blocks location application without backfill; resolved snapshotted bookings allow approval',async()=>{
 const legacy=harness(),pending=await legacy.request();legacy.state.bookings.push({id:randomUUID(),status:'COMPLETED',branchLocationSnapshot:null});const before=plain(legacy.state);
 await assert.rejects(legacy.review(pending.id),e=>e.getStatus()===409&&e.getResponse().code==='BRANCH_CHANGE_LEGACY_SNAPSHOTS');assert.deepEqual(plain(legacy.state),before);assert.equal(legacy.calls.updates,0);
 const h=harness(),request=await h.request(),oldDocument=plain(h.state.documents[0]);h.state.bookings.push(...[{status:'COMPLETED'},{status:'CANCELLED'},{status:'NO_SHOW'},{status:'EXPIRED'},{status:'PENDING',pendingExpiresAt:new Date(NOW)}].map(b=>({...b,id:randomUUID(),branchLocationSnapshot:{address:'Old approved address'}})));const books=plain(h.state.bookings);
 const result=await h.review(request.id);assert.equal(result.status,'APPROVED');assert.equal(result.version,1);assert.equal(+result.appliedAt,NOW);assert.equal(h.state.branch.status,'APPROVED');assert.equal(h.state.branch.address,h.body.address);assert.equal(h.state.branch.wardId,h.ids.ward);assert.equal(h.state.branch.districtId,null);assert.equal(h.state.documents[0].mediaId,h.ids.media);assert.equal(h.state.documents[0].status,'APPROVED');assert.equal(h.state.documents[0].id,oldDocument.id);assert.equal(+h.state.documents[0].createdAt,+new Date(oldDocument.createdAt));assert.equal(result.previousMediaId,oldDocument.mediaId);assert.ok(h.state.audits.some(row=>row.action==='BRANCH_CHANGE_DOCUMENT_REPLACED'&&row.metadata.previousMediaId===h.ids.oldMedia));assert.deepEqual(plain(h.state.bookings),books);assert.equal(h.state.outbox[1].eventType,'BRANCH_CHANGE_REVIEWED');
 await assert.rejects(h.review(request.id),e=>e.getStatus()===409);assert.equal(h.calls.updates,1);
});

test('registration-only approval keeps service location and is allowed despite existing active/legacy bookings',async()=>{
 const h=harness();Object.assign(h.body,{address:h.state.branch.address,wardId:null,districtId:h.ids.district});const request=await h.request();h.state.bookings.push({id:randomUUID(),status:'CONFIRMED',branchLocationSnapshot:null});
 const result=await h.review(request.id);assert.equal(result.status,'APPROVED');assert.equal(result.impact.changesLocation,false);assert.equal(h.state.branch.address,'Old approved address');assert.equal(h.state.branch.registrationType,'ENTERPRISE_BRANCH');assert.equal(h.state.bookings[0].branchLocationSnapshot,null);
});

test('uppercase UUIDs for the same ward/district do not create a location change or block a same-value approved PATCH',async()=>{
 for(const key of ['wardId','districtId']){
  const h=harness(),id=key==='wardId'?h.ids.ward:h.ids.district,other=key==='wardId'?'districtId':'wardId';
  h.state.branch[key]=id;h.state.branch[other]=null;Object.assign(h.body,{address:h.state.branch.address,[key]:id.toUpperCase(),[other]:null});
  const request=await h.request();assert.equal(request.proposedSnapshot[key],id);assert.equal(request.impact.changesLocation,false);
  h.state.bookings.push({id:randomUUID(),status:'CONFIRMED',branchLocationSnapshot:null});assert.equal((await h.review(request.id)).status,'APPROVED');
  const service=new modules.branches.BranchesService({client:h.client});h.tx.branch.findFirst=async()=>h.state.branch;h.tx.userRole.findFirst=async()=>({id:randomUUID()});h.tx.district.findUnique=async()=>({province:{code:'HCM'}});h.tx.ward.findUnique=async()=>({province:{code:'HCM'}});
  assert.equal((await service.update(h.owner,h.ids.branch,{[key]:id.toUpperCase()})).status,'APPROVED');
 }
});

test('review enforces session/admin/self-review/version/base/evidence checks and rolls back on outbox failure',async()=>{
 const cases=[[h=>h.controls.session=false,401],[h=>h.controls.admin=false,403],[h=>h.state.branch.business.owner.userId=h.ids.admin,403],[h=>h.state.requests[0].version=1,409],[h=>h.state.branch.address='Different approved base',409],[h=>h.state.documents[0].mediaId=randomUUID(),409],[h=>h.state.media.visibility='PUBLIC',409],[h=>h.state.branch.status='REJECTED',409],[h=>h.controls.failOutbox=true,null],[h=>h.controls.expireAfterReads=h.calls.sessionReads+3,401]];
 for(const [change,status]of cases){const h=harness(),request=await h.request();change(h);const before=plain(h.state);await assert.rejects(h.review(request.id),e=>status===null?/outbox/.test(e.message):e.getStatus()===status);assert.deepEqual(plain(h.state),before);}
});

test('serialization retry is bounded and repeated commands do not apply or publish twice',async()=>{
 const h=harness();h.controls.retries=1;const request=await h.request();assert.equal(h.state.requests.length,1);assert.equal(h.state.outbox.length,1);h.controls.retries=1;await h.review(request.id);assert.equal(h.state.outbox.length,2);await assert.rejects(h.review(request.id),e=>e.getStatus()===409);assert.equal(h.calls.updates,1);assert.equal(h.state.outbox.length,2);
 const fail=harness();fail.controls.retries=4;await assert.rejects(fail.request(),e=>e.getStatus()===409);assert.equal(fail.calls.transactions.length,4);assert.equal(fail.state.requests.length,0);
});

test('only the exact structured pending-request unique constraint becomes the pending conflict',async()=>{
 for(const failure of [{code:'P2002',meta:{modelName:'BranchChangeRequest',target:['branch_id']}},{code:'23505',cause:{constraint:'branch_change_requests_one_pending_per_branch'}}]){
  const h=harness();h.controls.failure=failure;await assert.rejects(h.request(),e=>e.getStatus()===409&&e.getResponse().code==='BRANCH_CHANGE_PENDING');assert.equal(h.state.requests.length,0);
 }
 const h=harness(),failure=Object.assign(Error('Unrelated unique'),{code:'P2002',meta:{modelName:'NotificationOutbox',target:['dedupe_key']}});h.controls.failure=failure;await assert.rejects(h.request(),e=>e===failure);
});

test('approved sensitive PATCH writes are rejected while same-value/contact edits and draft address editing remain compatible',async()=>{
 const h=harness(),service=new modules.branches.BranchesService({client:h.client});h.tx.branch.findFirst=async()=>h.state.branch;
 // Existing BranchesService grants query does not require branchId:null; its
 // independent mutation tests below retain that pre-existing API convention.
 h.tx.userRole.findFirst=async()=>({id:randomUUID()});h.tx.district.findUnique=async()=>({province:{code:'HCM'}});h.tx.ward.findUnique=async()=>({province:{code:'HCM'}});
 for(const input of [{address:'Bypass address'},{registrationType:'ENTERPRISE_BRANCH'},{wardId:h.ids.ward},{districtId:null}])await assert.rejects(service.update(h.owner,h.ids.branch,input),e=>e.getStatus()===409&&e.getResponse().code==='BRANCH_CHANGE_REVIEW_REQUIRED');
 assert.equal(h.calls.updates,0);await service.update(h.owner,h.ids.branch,{address:h.state.branch.address,registrationType:h.state.branch.registrationType,contactPhone:'0901234567'});assert.equal(h.state.branch.contactPhone,'0901234567');
 h.state.branch.status='DRAFT';await service.update(h.owner,h.ids.branch,{address:'Updated draft address'});assert.equal(h.state.branch.address,'Updated draft address');
});

test('new request/review DTOs reject invalid ids, null mandatory values and stale-version range while accepting full snapshots',async()=>{
 const {ValidationPipe}=require('@nestjs/common'),pipe=new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true});
 const bodyType=Reflect.getMetadata('design:paramtypes',modules.controller.BranchChangesController.prototype,'create')[2],reviewType=Reflect.getMetadata('design:paramtypes',modules.controller.AdminBranchChangesController.prototype,'review')[2],h=harness();
 const valid=await pipe.transform(h.body,{type:'body',metatype:bodyType});assert.equal(valid.address,h.body.address);
 for(const patch of [{address:null},{address:' '},{registrationType:null},{mediaId:'bad'},{wardId:'bad'},{reason:null},{admin:true}])await assert.rejects(pipe.transform({...h.body,...patch},{type:'body',metatype:bodyType}),e=>e.getStatus()===400);
 for(const patch of [{expectedVersion:-1},{expectedVersion:2147483647},{expectedVersion:null},{decision:'PENDING'},{note:null}])await assert.rejects(pipe.transform({decision:'APPROVE',expectedVersion:0,...patch},{type:'body',metatype:reviewType}),e=>e.getStatus()===400);
});

test('private proposal PDF access is limited to linked evidence and owner/admin scope, never arbitrary tenant uploads',async()=>{
 const filename=path.resolve(__dirname,'../../src/media/media-access.ts'),module={exports:{}};
 const js=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023}}).outputText;
 vm.runInNewContext(js,{module,exports:module.exports,Date:Clock,require:id=>{
  if(id.includes('generated/prisma/client'))return {Prisma:{}};
  if(id.includes('services/category-cover'))return {PUBLIC_CATEGORY_COVER:{}};
  if(id.includes('services/services.service'))return {PUBLIC_SERVICE:{}};
  if(id.includes('combos/combos.service'))return {PUBLIC_COMBO:{}};
  if(id.includes('staff/staff.service'))return {PUBLIC_STAFF:{}};
  if(id.includes('customers/customer-access'))return {};
  return require(id);
 }});
 const h=harness(),request=await h.request();let evidenceReads=0;
 h.tx.businessDocument={findFirst:async()=>null};h.tx.branchDocument.findFirst=async()=>null;
 h.tx.mediaFile.findFirst=async({where})=>where.id===h.ids.media&&!h.state.media.deletedAt?h.state.media:null;
 h.tx.business={findFirst:async({where})=>where.owner?.userId===h.ids.owner?{id:h.ids.business}:null};
 h.tx.branchChangeRequest.findFirst=async({where})=>{evidenceReads++;assert.equal(where.branchId,h.ids.branch);assert.equal(where.branch.businessId,h.ids.business);return where.OR.some(row=>row.mediaId===request.mediaId||row.previousMediaId===request.previousMediaId)&&!h.state.branch.deletedAt&&!h.state.branch.business.deletedAt?{id:request.id}:null;};
 assert.equal((await module.exports.requirePrivateMedia(h.tx,h.admin,h.ids.media)).id,h.ids.media);assert.equal(evidenceReads,1);
 assert.equal((await module.exports.requirePrivateMedia(h.tx,h.owner,h.ids.media)).id,h.ids.media);
 h.state.requests=[];h.tx.branchChangeRequest.findFirst=async()=>null;await assert.rejects(module.exports.requirePrivateMedia(h.tx,h.admin,h.ids.media),e=>e.getStatus()===404);
 h.state.media.purpose='PROMOTIONAL';await assert.rejects(module.exports.requirePrivateMedia(h.tx,h.admin,h.ids.media),e=>e.getStatus()===404);
 h.controls.session=false;await assert.rejects(module.exports.requirePrivateMedia(h.tx,h.owner,h.ids.media),e=>e.getStatus()===401);
});
