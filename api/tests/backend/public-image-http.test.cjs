const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),path=require('node:path');

test('public thumbnails and conditional reads keep live authorization, originals/private headers and catalog covers',async()=>{
 process.env.MEDIA_IMAGE_CACHE_DIR=path.resolve('.local/test-results/http-image-cache-'+randomUUID());
 const h=await require('./media-fixture.cjs').mediaSetup(),{R2MediaStorage}=await import('../../dist/media/media-storage.js'),original=R2MediaStorage.prototype.get;let reads=0;
 R2MediaStorage.prototype.get=async function(...args){reads++;return original.apply(this,args);};
 try{
  const upload=await h.upload({purpose:'PROMOTIONAL',businessId:h.f.business.id,branchId:h.f.branch.id});assert.equal(upload.status,201);const media=await upload.json();
  await h.db.serviceImage.create({data:{serviceId:h.f.service.id,mediaId:media.id,imageType:'PROMOTIONAL',visibility:'PUBLIC'}});
  await h.db.branchImage.create({data:{branchId:h.f.branch.id,mediaId:media.id}});await h.db.mediaFile.update({where:{id:media.id},data:{visibility:'PUBLIC'}});
  const url=h.base+'/api/v1/media/public/'+media.id,thumbnail=url+'/thumbnail?width=640';
  const replies=await Promise.all(Array.from({length:4},()=>fetch(thumbnail)));assert.ok(replies.every(r=>r.status===200));assert.equal(reads,1);
  const etag=replies[0].headers.get('etag');assert.ok(etag);assert.match(replies[0].headers.get('cache-control'),/private, no-cache/);assert.equal(replies[0].headers.get('pragma'),null);assert.equal(replies[0].headers.get('content-type'),'image/webp');
  const encoded=Buffer.from(await replies[0].arrayBuffer());assert.equal((await require('sharp')(encoded).metadata()).format,'webp');
  const conditional=await fetch(thumbnail,{headers:{'if-none-match':etag}});assert.equal(conditional.status,304);assert.equal((await conditional.arrayBuffer()).byteLength,0);assert.equal(reads,1);
  assert.equal((await fetch(url+'/thumbnail?width=999')).status,400);assert.equal((await fetch(url+'/thumbnail?width=640&source=private')).status,400);
  const privateReply=await fetch(h.base+'/api/v1/media/'+media.id+'/content',{headers:{authorization:'Bearer '+h.f.ownerToken,'if-none-match':'*'}});assert.equal(privateReply.status,200);assert.match(privateReply.headers.get('cache-control'),/no-store/);assert.equal(privateReply.headers.get('etag'),null);assert.equal(privateReply.headers.get('content-type'),'image/png');
  const services=await(await fetch(h.base+'/api/v1/services?businessId='+h.f.business.id)).json(),service=services.items.find(row=>row.id===h.f.service.id);assert.equal(service.imageUrl,'/api/v1/media/public/'+media.id);assert.equal(service.branch.business.id,h.f.business.id);
  const branches=await(await fetch(h.base+'/api/v1/branches/business/'+h.f.business.id)).json();assert.equal(branches.items[0].coverUrl,'/api/v1/media/public/'+media.id);
  await h.db.mediaFile.update({where:{id:media.id},data:{visibility:'PRIVATE'}});
  const denied=await fetch(thumbnail,{headers:{'if-none-match':etag}});assert.equal(denied.status,404);assert.match(denied.headers.get('cache-control'),/no-store/);
  assert.equal((await fetch(url,{headers:{'if-none-match':'*'}})).status,404);
  const hidden=await(await fetch(h.base+'/api/v1/services?businessId='+h.f.business.id)).json();assert.equal(hidden.items[0].imageUrl,null);
 }finally{R2MediaStorage.prototype.get=original;await h.close();delete process.env.MEDIA_IMAGE_CACHE_DIR;}
});

test('public R2 waits do not hold a database transaction and a visibility change wins before bytes are returned',async()=>{
 const h=await require('./media-fixture.cjs').mediaSetup(),{R2MediaStorage}=await import('../../dist/media/media-storage.js'),original=R2MediaStorage.prototype.get;
 let release,signal,pending;const reading=new Promise(r=>signal=r),gate=new Promise(r=>release=r);
 try{
  const upload=await h.upload({purpose:'PROMOTIONAL',businessId:h.f.business.id,branchId:h.f.branch.id});assert.equal(upload.status,201);const media=await upload.json();
  await h.db.branchImage.create({data:{branchId:h.f.branch.id,mediaId:media.id}});await h.db.mediaFile.update({where:{id:media.id},data:{visibility:'PUBLIC'}});
  R2MediaStorage.prototype.get=async function(...args){const bytes=await original.apply(this,args);signal();await gate;return bytes;};
  pending=fetch(h.base+'/api/v1/media/public/'+media.id);await reading;
  const idle=await h.db.$queryRaw`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND state='idle in transaction'`;
  assert.equal(idle[0].count,0);
  const changed=h.db.mediaFile.update({where:{id:media.id},data:{visibility:'PRIVATE'}});
  let timeout;try{await Promise.race([changed,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('R2 wait retained media lock')),2000);})]);}finally{clearTimeout(timeout);release();await changed;}
  assert.equal((await pending).status,404);
 }finally{release?.();if(pending)await Promise.allSettled([pending]);R2MediaStorage.prototype.get=original;await h.close();}
});
