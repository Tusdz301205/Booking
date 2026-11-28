const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
require('reflect-metadata');

// No application, database client, network request or .env is created by this
// suite. All transaction/model operations below are in-memory doubles.
async function branchHarness(patch={}){
 const {BranchesService}=await import('../../dist/branches/branches.service.js');
 const branch={id:randomUUID(),businessId:randomUUID(),status:'DRAFT',wardId:null,contactPhone:'0901234567',registrationType:'BUSINESS_LOCATION',business:{status:'APPROVED'},ward:null,district:{province:{code:'HCM'}},...patch};
 const calls={updates:[],documents:[],audits:[]};
 const tx={$queryRaw:async()=>[],userSession:{findFirst:async()=>({id:'test-session'})},branch:{findFirst:async()=>branch,update:async args=>{calls.updates.push(args);return {...branch,...args.data};}},userRole:{findFirst:async()=>({id:randomUUID()})},branchDocument:{findFirst:async args=>{calls.documents.push(args);return {id:randomUUID()};}},auditLog:{create:async args=>{calls.audits.push(args);return args.data;}}};
 const service=new BranchesService({client:{$transaction:async work=>work(tx)}});
 return {branch,tx,calls,submit:confirmed=>service.submit({userId:randomUUID()},branch.id,confirmed)};
}
test('branch patch DTO rejects clearing verification fields while omitted and valid updates remain compatible',async()=>{
 const {ValidationPipe}=require('@nestjs/common'),{BranchesModule}=await import('../../dist/branches/branches.controller.js');
 const [controller]=Reflect.getMetadata('controllers',BranchesModule);
 // Use the exact DTO types bound to the HTTP endpoints, including their
 // class-transformer trim decorators and global validation behavior.
 const patchType=Reflect.getMetadata('design:paramtypes',controller.prototype,'update')[2];
 const createType=Reflect.getMetadata('design:paramtypes',controller.prototype,'create')[2];
 const pipe=new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true});
 const patch=value=>pipe.transform(value,{type:'body',metatype:patchType});
 const omitted=await patch({description:'Updated description'});
 assert.equal(omitted.registrationType,undefined);assert.equal(omitted.contactPhone,undefined);
 for(const registrationType of [null,'','   ','INVALID',0,false]){
  await assert.rejects(patch({registrationType}),e=>e.getStatus()===400&&e.getResponse().message.some(message=>message.startsWith('registrationType ')));
 }
 for(const contactPhone of [null,'','   ','123',false]){
  await assert.rejects(patch({contactPhone}),e=>e.getStatus()===400&&e.getResponse().message.some(message=>message.startsWith('contactPhone ')));
 }
 for(const registrationType of ['BUSINESS_LOCATION','ENTERPRISE_BRANCH','EXISTING_REGISTERED_ADDRESS']){
  const valid=await patch({registrationType,contactPhone:' 0901234567 '});
  assert.equal(valid.registrationType,registrationType);assert.equal(valid.contactPhone,'0901234567');
 }
 // Drafts may still be created before their verification details are filled;
 // the existing submission checks remain responsible for completeness.
 const draft=await pipe.transform({name:'New branch',address:'123 Example Street'},{type:'body',metatype:createType});
 assert.equal(draft.registrationType,undefined);assert.equal(draft.contactPhone,undefined);
});

test('district-only and ward registrations both require confirmation and registration details before submission',async()=>{
 for(const wardId of [null,randomUUID()]){
  let h=await branchHarness({wardId});await assert.rejects(h.submit(undefined),e=>e.getStatus()===400);assert.equal(h.calls.updates.length,0);assert.equal(h.calls.documents.length,0);
  for(const patch of [{contactPhone:null},{contactPhone:'   '},{registrationType:null}]){
   h=await branchHarness({wardId,...patch});await assert.rejects(h.submit(true),e=>e.getStatus()===409);assert.equal(h.calls.updates.length,0);
  }
 }
});
test('a complete legacy district-only registration remains supported and requires its own registration PDF',async()=>{
 const h=await branchHarness(),result=await h.submit(true);assert.equal(result.status,'PENDING');assert.equal(h.calls.updates.length,1);assert.equal(h.calls.audits.length,1);
 const {where}=h.calls.documents[0];assert.equal(where.documentType,'BRANCH_REGISTRATION');assert.equal(where.branchId,h.branch.id);assert.equal(where.media.branchId,h.branch.id);assert.equal(where.media.businessId,h.branch.businessId);assert.equal(where.media.mimeType,'application/pdf');assert.equal(where.media.visibility,'PRIVATE');
 const missing=await branchHarness();missing.tx.branchDocument.findFirst=async()=>null;await assert.rejects(missing.submit(true),e=>e.getStatus()===409);assert.equal(missing.calls.updates.length,0);
});
test('ward-only submission, invalid parent/region and pending replay preserve lifecycle behavior',async()=>{
 const h=await branchHarness({wardId:randomUUID(),district:null,ward:{province:{code:'HCM'}}});assert.equal((await h.submit(true)).status,'PENDING');
 for(const patch of [{business:{status:'DRAFT'}},{district:{province:{code:'OTHER'}}},{status:'APPROVED'}]){const invalid=await branchHarness(patch);await assert.rejects(invalid.submit(true),e=>e.getStatus()===409);assert.equal(invalid.calls.updates.length,0);}
 const pending=await branchHarness({status:'PENDING'});assert.equal((await pending.submit(undefined)).status,'PENDING');assert.equal(pending.calls.updates.length,0);
});
test('service and business queries accept ward filters while retaining district and public eligibility',async()=>{
 const {ServicesService,PUBLIC_SERVICE}=await import('../../dist/services/services.service.js'),{PublicBusinessesService}=await import('../../dist/businesses/public-businesses.service.js');
 for(const filters of [{wardId:randomUUID()},{districtId:randomUUID()},{wardId:randomUUID(),districtId:randomUUID()}]){
  const captures=[],model={findMany:async args=>{captures.push(args);return [];},count:async args=>{captures.push(args);return 0;}};
  const client={$transaction:async operations=>typeof operations==='function'?operations({service:model,business:model}):Promise.all(operations),service:model,business:model};
  await new ServicesService({client}).list({page:1,limit:20,sort:'name',...filters});
  assert.deepEqual(captures[0].where.AND[0],PUBLIC_SERVICE);assert.deepEqual(captures[0].where.AND[1].branch,filters);assert.deepEqual(captures[0].where,captures[1].where);
  captures.length=0;await new PublicBusinessesService({client}).list({page:1,limit:20,...filters});
  const branch=captures[0].where.branch_business.some;for(const [key,value]of Object.entries(filters))assert.equal(branch[key],value);assert.equal(branch.status,'APPROVED');assert.equal(branch.deletedAt,null);assert.deepEqual(captures[0].where,captures[1].where);
 }
});
test('wardId DTO validates UUIDs and report cohort covers ward/district without multiplying service rows',async()=>{
 const {validate}=require('class-validator'),{ServiceQuery}=await import('../../dist/services/dto/services.dto.js'),{catalogCohort}=await import('../../dist/reports/admin-report-queries.js');
 const good=Object.assign(new ServiceQuery(),{wardId:randomUUID()});assert.equal((await validate(good)).length,0);
 const bad=Object.assign(new ServiceQuery(),{wardId:'invalid'});assert.ok((await validate(bad)).some(error=>error.property==='wardId'));
 const query=catalogCohort({}),sql=query.sql;assert.match(sql,/EXISTS\(SELECT 1 FROM wards w JOIN provinces p/);assert.match(sql,/OR EXISTS/);assert.match(sql,/w\.id=br\.ward_id/);assert.match(sql,/d\.id=br\.district_id/);
 // An EXISTS geography predicate leaves each service represented once even
 // when a branch contains both old district and current ward references.
 assert.doesNotMatch(sql,/\n\s+JOIN districts d ON d.id=br.district_id/);
});
