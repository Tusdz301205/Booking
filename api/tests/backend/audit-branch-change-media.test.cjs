const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
require('reflect-metadata');
// Compiled helper + fake model operations only. No Prisma instance, env, storage,
// server or database is created. Run the ordinary local build before this suite.
async function harness(){
 const access=await import('../../dist/media/media-access.js');
 const ids={media:randomUUID(),previous:randomUUID(),business:randomUUID(),branch:randomUUID(),admin:randomUUID(),owner:randomUUID(),session:randomUUID()};
 const controls={admin:true,owner:false,session:true,request:true},calls=[];
 const media={id:ids.media,businessId:ids.business,branchId:ids.branch,purpose:'LEGAL_DOCUMENT',visibility:'PRIVATE',mimeType:'application/pdf',deletedAt:null};
 const tx={
  userSession:{findFirst:async()=>controls.session?{id:ids.session}:null},mediaFile:{findFirst:async({where})=>({...media,id:where.id})},
  userRole:{findFirst:async({where})=>where.role.code==='PLATFORM_ADMIN'?(controls.admin?{id:randomUUID()}:null):(controls.owner?{id:randomUUID()}:null)},
  businessDocument:{findFirst:async()=>null},branchDocument:{findFirst:async()=>null},
  branchChangeRequest:{findFirst:async args=>{calls.push(args);return controls.request?{id:randomUUID()}:null;}},
  business:{findFirst:async()=>controls.owner?{id:ids.business}:null},branch:{findFirst:async()=>({id:ids.branch})},
 };
 const actor={userId:ids.admin,sessionId:ids.session};
 return {access,tx,ids,controls,calls,media,actor,read:id=>access.requirePrivateMedia(tx,actor,id??ids.media)};
}

test('reviewer can read only request-linked current/previous private branch evidence using the correct branch/business scope',async()=>{
 const h=await harness();
 for(const id of [h.ids.media,h.ids.previous]){
  assert.equal((await h.read(id)).id,id);
  const where=h.calls.at(-1).where;
  assert.deepEqual(where.OR,[{mediaId:id},{previousMediaId:id}]);assert.equal(where.branchId,h.ids.branch);
  assert.equal(where.branch.businessId,h.ids.business);assert.equal(where.branch.deletedAt,null);assert.equal(where.branch.business.deletedAt,null);
 }
 h.controls.request=false;await assert.rejects(h.read(),error=>error.getStatus()===404);
});

test('request evidence does not bypass session or owner grants and is never public',async()=>{
 const h=await harness();h.controls.session=false;await assert.rejects(h.read(),error=>error.getStatus()===401);assert.equal(h.calls.length,0);
 h.controls.session=true;h.controls.admin=false;h.controls.owner=true;h.actor.userId=h.ids.owner;assert.equal((await h.read()).id,h.ids.media);assert.equal(h.calls.length,0);
 h.controls.owner=false;await assert.rejects(h.read(),error=>error.getStatus()===404);
 await assert.rejects(h.access.requirePublicMedia(h.tx,h.ids.media),error=>error.getStatus()===404);assert.equal(h.calls.length,0);
});
