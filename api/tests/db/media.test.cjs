const {seed}=require('./fixtures.cjs');
const {booking,flush}=require('./booking-fixtures.cjs');
const file=(c,h,f,fields={})=>h.insert(c,'media_files',{id:h.randomUUID(),purpose:'RESULT',storage_key:'test-only/'+h.randomUUID(),mime_type:'image/png',size_bytes:10,sha256:'a'.repeat(64),business_id:f.businessA.id,uploader_id:f.users.ownerA.id,...fields});
const image=(c,h,f,m,fields={})=>h.insert(c,'service_images',{id:h.randomUUID(),service_id:f.serviceA.id,media_id:m.id,image_type:'RESULT',...fields});
const consent=(f)=>({consent_subject_id:f.customers.A.id,consent_captured_at:'2049-01-01T00:00:00Z',consent_source:'TEST ONLY signed consent',consent_version:'test-v1',consent_captured_by_id:f.users.ownerA.id,published_at:'2049-01-02T00:00:00Z',published_by_id:f.users.ownerA.id,visibility:'PUBLIC'});
const test=fn=>async h=>h.transaction(async c=>fn(c,await seed(c,h),h));
const cases={
 'private RESULT needs no publication consent':test(async(c,f,h)=>{const m=await file(c,h,f);await image(c,h,f,m);await flush(c);}),
 'public RESULT with identified customer and full consent accepts':test(async(c,f,h)=>{const m=await file(c,h,f,{visibility:'PUBLIC'});await image(c,h,f,m,consent(f));await flush(c);}),
 'off-booking identified subject needs private same-tenant proof':test(async(c,f,h)=>{
  const proof=await file(c,h,f,{purpose:'CONSENT_PROOF'}),m=await file(c,h,f,{visibility:'PUBLIC'});
  await image(c,h,f,m,{...consent(f),consent_subject_id:null,consent_subject_reference:'TEST ONLY external person',proof_media_id:proof.id});await flush(c);
 }),
 'result media PUBLIC alone is insufficient':test(async(c,f,h)=>{await h.rejects(c,()=>file(c,h,f,{visibility:'PUBLIC'}),'23514');}),
 'withdrawal can hide image and bytes atomically':test(async(c,f,h)=>{
  const m=await file(c,h,f,{visibility:'PUBLIC'}),i=await image(c,h,f,m,consent(f));await flush(c);
  await c.query("UPDATE service_images SET visibility='PRIVATE',revoked_at=now() WHERE id=$1",[i.id]);
  await c.query("UPDATE media_files SET visibility='PRIVATE' WHERE id=$1",[m.id]);await flush(c);
 }),
 'withdrawal leaving PUBLIC bytes rejects':test(async(c,f,h)=>{
  const m=await file(c,h,f,{visibility:'PUBLIC'}),i=await image(c,h,f,m,consent(f));await flush(c);
  await h.rejects(c,()=>c.query("UPDATE service_images SET visibility='PRIVATE',revoked_at=now() WHERE id=$1",[i.id]),'23514');
 }),
 'proof deletion cannot invalidate existing public result':test(async(c,f,h)=>{
  const proof=await file(c,h,f,{purpose:'CONSENT_PROOF'}),m=await file(c,h,f,{visibility:'PUBLIC'});
  await image(c,h,f,m,{...consent(f),consent_subject_id:null,consent_subject_reference:'TEST ONLY external',proof_media_id:proof.id});await flush(c);
  await h.rejects(c,()=>c.query('UPDATE media_files SET deleted_at=now() WHERE id=$1',[proof.id]),'23514');
 }),
 'booking provenance requires actual customer and branch':test(async(c,f,h)=>{
  const b=await booking(c,h,f),m=await file(c,h,f);
  await h.rejects(c,()=>image(c,h,f,m,{booking_id:b.parent.id,consent_subject_id:f.customers.B.id}),'23514');
  await image(c,h,f,m,{booking_id:b.parent.id,booking_service_id:b.items[0].id,consent_subject_id:f.customers.A.id});await flush(c);
 }),
 'RESULT cannot masquerade as promotional gallery bytes':test(async(c,f,h)=>{
  const m=await file(c,h,f);await h.rejects(c,()=>h.insert(c,'business_images',{id:h.randomUUID(),business_id:f.businessA.id,media_id:m.id}),'23514');
  await h.rejects(c,()=>image(c,h,f,m,{image_type:'PROMOTIONAL'}),'23514');
 }),
 'promotional and document same-tenant links accept':test(async(c,f,h)=>{
  const m=await file(c,h,f,{purpose:'PROMOTIONAL'});await h.insert(c,'business_images',{id:h.randomUUID(),business_id:f.businessA.id,media_id:m.id});
  const doc=await file(c,h,f,{purpose:'LEGAL_DOCUMENT'});await h.insert(c,'business_documents',{id:h.randomUUID(),business_id:f.businessA.id,media_id:doc.id,document_type:'TEST ONLY LICENSE'});await flush(c);
 }),
 'foreign tenant media links reject':test(async(c,f,h)=>{const m=await file(c,h,f,{business_id:f.businessB.id});await h.rejects(c,()=>image(c,h,f,m),'23514');}),
 'foreign proof rejects':test(async(c,f,h)=>{const m=await file(c,h,f),p=await file(c,h,f,{purpose:'CONSENT_PROOF',business_id:f.businessB.id});await h.rejects(c,()=>image(c,h,f,m,{proof_media_id:p.id}),'23514');}),
 'purpose and bytes cannot be rewritten':test(async(c,f,h)=>{const m=await file(c,h,f);for(const [col,value] of [['purpose','PROMOTIONAL'],['storage_key','test-only/changed'],['business_id',f.businessB.id]])await h.rejects(c,()=>c.query('UPDATE media_files SET '+col+'=$1 WHERE id=$2',[value,m.id]),'23514');}),
};
for(const purpose of ['LEGAL_DOCUMENT','CONSENT_PROOF'])cases['private-only '+purpose]=test(async(c,f,h)=>{await h.rejects(c,()=>file(c,h,f,{purpose,visibility:'PUBLIC'}),'23514');});
for(const key of ['consent_subject_id','consent_captured_at','consent_source','consent_version','consent_captured_by_id','published_at','published_by_id'])cases['public result missing '+key]=test(async(c,f,h)=>{const m=await file(c,h,f);await h.rejects(c,()=>image(c,h,f,m,{...consent(f),[key]:null}),'23514');});
for(const [name,fields] of Object.entries({revoked:{revoked_at:'2049-01-03T00:00:00Z'},deleted:{deleted_at:'2049-01-03T00:00:00Z'},captureAfterPublication:{consent_captured_at:'2049-02-01T00:00:00Z'},anonymousNoProof:{consent_subject_id:null,consent_subject_reference:'TEST ONLY external'}}))cases['public result rejects '+name]=test(async(c,f,h)=>{const m=await file(c,h,f);await h.rejects(c,()=>image(c,h,f,m,{...consent(f),...fields}),'23514');});
module.exports=cases;
Object.defineProperty(module.exports,'exportsFixtures',{value:{file,image,consent}});
