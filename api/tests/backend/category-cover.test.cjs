const {test}=require('node:test'),assert=require('node:assert/strict');

test('category covers upload, publish, replace and remove with tenant, purpose and public delivery gates',async()=>{
 const h=await require('./media-fixture.cjs').mediaSetup();
 try {
  const {db,f,base}=h,id=f.service.categoryId,route='/api/v1/services/categories/business/'+f.business.id+'/'+id;
  const request=(method,path,body,token=f.ownerToken)=>fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const upload=async()=>{const r=await h.upload({purpose:'PROMOTIONAL',businessId:f.business.id});assert.equal(r.status,201);return r.json();};
  const a=await upload(),b=await upload(),image='/api/v1/media/public/'+a.id;
  assert.equal((await request('GET',image,null,null)).status,404);
  assert.equal((await request('PATCH',route,{coverMediaId:'invalid'})).status,400);
  const customer=await f.account('CUSTOMER');
  assert.equal((await request('PATCH',route,{coverMediaId:a.id},customer.token)).status,403);
  const foreign=await require('./booking-fixture.cjs').bookingFixture(db,0);
  const other=await db.mediaFile.create({data:{purpose:'PROMOTIONAL',businessId:foreign.business.id,uploaderId:foreign.ownerUser.id,storageKey:require('node:crypto').randomUUID()+'.bin',mimeType:'image/png',sizeBytes:1,sha256:'a'.repeat(64)}});
  assert.equal((await request('PATCH',route,{coverMediaId:other.id})).status,400);
  assert.equal((await db.mediaFile.findUniqueOrThrow({where:{id:other.id}})).visibility,'PRIVATE');
  await assert.rejects(db.serviceCategory.update({where:{id},data:{coverMediaId:other.id}}));
  const result=await h.upload({purpose:'RESULT',businessId:f.business.id,branchId:f.branch.id});assert.equal(result.status,201);
  assert.equal((await request('PATCH',route,{coverMediaId:(await result.json()).id})).status,400);
  assert.equal((await request('PATCH',route,{coverMediaId:a.id})).status,200);
  assert.equal((await request('GET',image,null,null)).status,200,'a category cover alone authorizes public bytes');
  const list=async()=>{const r=await request('GET','/api/v1/services/categories?businessId='+f.business.id,null,null);assert.equal(r.status,200);return (await r.json()).items.find(row=>row.id===id);};
  assert.equal((await list()).coverUrl,image);
  await db.mediaFile.update({where:{id:a.id},data:{visibility:'PRIVATE'}});
  assert.equal((await list()).coverUrl,null);assert.equal((await list()).coverMediaId,null);
  assert.equal((await request('GET',image,null,null)).status,404);
  await db.mediaFile.update({where:{id:a.id},data:{visibility:'PUBLIC'}});
  await db.service.update({where:{id:f.service.id},data:{isBookable:false}});
  assert.equal(await list(),undefined);assert.equal((await request('GET',image,null,null)).status,404);
  await db.service.update({where:{id:f.service.id},data:{isBookable:true}});
  assert.equal((await request('PATCH',route,{coverMediaId:b.id})).status,200);
  assert.equal((await request('GET',image,null,null)).status,404,'replaced cover loses its only public use');
  assert.equal((await list()).coverMediaId,b.id);
  assert.equal((await request('PATCH',route,{coverMediaId:null})).status,200);
  assert.equal((await list()).coverUrl,null);
  assert.equal((await request('GET','/api/v1/media/public/'+b.id,null,null)).status,404);
  const createRoute='/api/v1/services/categories/business/'+f.business.id;
  const created=await request('POST',createRoute,{name:'TEST ONLY Covered category',slug:'test-only-covered',coverMediaId:a.id});assert.equal(created.status,201);
  assert.equal((await created.json()).coverMediaId,a.id);
  assert.equal((await request('GET',image,null,null)).status,404,'a category with no public services never exposes cover bytes');
 } finally {await h.close();}
});
