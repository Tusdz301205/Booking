const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mediaSetup,png}=require('./media-fixture.cjs');

test('Owner registers legal business details, links a logo and certificate, then submits for review',async()=>{
 const s=await mediaSetup(),{db,f,base}=s;
 try{
  const path='business/'+f.business.id;
  const call=(method,route,body,token=f.ownerToken)=>fetch(base+'/api/v1/'+route,{method,headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  await db.business.update({where:{id:f.business.id},data:{status:'DRAFT',legalEntityType:null,legalName:null,registrationNumber:null,registeredAddress:null}});
  assert.equal((await call('POST',path+'/submit',{})).status,409);
  const legal={serviceFocus:'Salon tóc, Nail',legalEntityType:'HOUSEHOLD_BUSINESS',legalName:'TEST ONLY legal household',registrationNumber:'TEST-ONLY-REG-123',registeredAddress:'TEST ONLY registered address'};
  const saved=await call('PATCH',path,legal);assert.equal(saved.status,200,await saved.clone().text());assert.equal((await saved.json()).legalEntityType,'HOUSEHOLD_BUSINESS');
  assert.equal((await call('POST',path+'/submit',{})).status,409);
  const logoUpload=await s.upload({purpose:'PROMOTIONAL',businessId:f.business.id});assert.equal(logoUpload.status,201,await logoUpload.clone().text());
  const logo=await logoUpload.json(),linked=await call('PATCH',path+'/logo',{mediaId:logo.id});
  assert.equal(linked.status,200,await linked.clone().text());assert.equal((await linked.json()).logoMediaId,logo.id);
  assert.equal((await db.mediaFile.findUniqueOrThrow({where:{id:logo.id}})).visibility,'PUBLIC');
  const customer=await f.account('CUSTOMER');
  assert.equal((await call('PATCH',path+'/logo',{mediaId:logo.id},customer.token)).status,403);
  const imageEvidence=await s.upload({purpose:'LEGAL_DOCUMENT',businessId:f.business.id});
  assert.equal(imageEvidence.status,201,await imageEvidence.clone().text());
  const imageDocument=await call('POST',path+'/documents',{mediaId:(await imageEvidence.json()).id,documentType:'BUSINESS_LICENSE'});
  assert.equal(imageDocument.status,201,await imageDocument.clone().text());
  const attachedImage=await imageDocument.json();
  assert.equal((await call('POST',path+'/submit',{})).status,409);
  const pdf=Buffer.from('%PDF-1.7\nTEST ONLY business registration\n%%EOF\n');
  const legalUpload=await s.upload({purpose:'LEGAL_DOCUMENT',businessId:f.business.id},f.ownerToken,pdf,'application/pdf');
  assert.equal(legalUpload.status,201,await legalUpload.clone().text());
  const evidence=await legalUpload.json(),attached=await call('PATCH',path+'/documents/'+attachedImage.id,{mediaId:evidence.id,expectedUpdatedAt:attachedImage.updatedAt});
  assert.equal(attached.status,200,await attached.clone().text());
  const submitted=await call('POST',path+'/submit',{});
  assert.equal(submitted.status,201,await submitted.clone().text());assert.equal((await submitted.json()).status,'PENDING');
  assert.equal((await call('PATCH',path,{legalName:'TEST ONLY changed legal name'})).status,409);
  assert.equal((await db.business.findUniqueOrThrow({where:{id:f.business.id}})).registrationNumber,legal.registrationNumber);
 }finally{await s.close();}
});
