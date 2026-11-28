const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
test('HTTP configured reference lists expose only HCM, validate pagination and isolate district province scope',async()=>{
 const url=await require('./isolated-db.cjs').isolatedDatabase();process.env.DATABASE_URL=url.href;
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl(),db=app.get(PrismaService).client,get=path=>fetch(base+'/api/v1/locations/'+path),marker=randomUUID(),province=await db.province.upsert({where:{code:'HCM'},update:{},create:{code:'HCM',name:'TEST ONLY HCM'}}),outside=await db.province.create({data:{code:'TEST-'+randomUUID(),name:'TEST ONLY outside'}});
  const first=await db.district.create({data:{provinceId:province.id,code:'A-'+marker,name:'TEST ONLY A '+marker}}),second=await db.district.create({data:{provinceId:province.id,code:'B-'+marker,name:'TEST ONLY B '+marker}});await db.district.create({data:{provinceId:outside.id,code:marker,name:'TEST ONLY Outside '+marker}});
  let response=await get('provinces');assert.equal(response.status,200);const provinces=await response.json();assert.equal(provinces.total,1);assert.equal(provinces.items[0].code,'HCM');assert.deepEqual(Object.keys(provinces.items[0]).sort(),['code','id','name']);
  response=await get('districts?search='+marker.toUpperCase()+'&limit=1&provinceId='+province.id);assert.equal(response.status,200);let list=await response.json();assert.equal(list.total,2);assert.equal(list.items[0].id,first.id);assert.deepEqual(Object.keys(list.items[0]).sort(),['code','id','name','provinceId']);list=await (await get('districts?search='+marker+'&limit=1&page=2')).json();assert.equal(list.total,2);assert.equal(list.items[0].id,second.id);
  assert.equal((await get('districts?provinceId='+outside.id)).status,404);assert.equal((await get('districts?provinceId='+randomUUID())).status,404);
  for(const path of ['districts?limit=101','districts?page=0','districts?provinceId=invalid','provinces?code=HN','districts?search=%20'])assert.equal((await get(path)).status,400);assert.equal((await (await get('districts?search='+randomUUID())).json()).total,0);
 }finally{await app.close();}
});
