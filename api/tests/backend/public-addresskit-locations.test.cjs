const {test}=require('node:test'),assert=require('node:assert/strict');
test('public areas use official codes/names and preserve UUID filters without listing synthetic districts',async()=>{
 const {addressKit}=await import('../../dist/locations/addresskit.js'),{LocationsService}=await import('../../dist/locations/locations.service.js');
 const original=addressKit.wards;addressKit.wards=async()=>({items:[{code:'26734',name:'Phường Bến Thành'},{code:'00001',name:'Phường An A'}]});
 try{let where;const service=new LocationsService({client:{ward:{findMany:async args=>{where=args.where;return[{id:'existing-uuid',code:'HCM-003',name:'phường Bến Thành',provinceId:'hcm'},{id:'fake',code:'TEST-ONLY',name:'TEST ONLY ward',provinceId:'hcm'}]}}}});
 const result=await service.publicWards({page:1,limit:20});assert.equal(where.province.code,'HCM');assert.equal(result.items[0].id,'existing-uuid');assert.equal(result.items[0].name,'Phường Bến Thành');assert.equal(result.total,1);
 assert.equal((await service.publicWards({page:1,limit:20,search:'TEST ONLY'})).total,0);
 assert.equal((await service.publicWards({page:2,limit:1})).items.length,0);
 }finally{addressKit.wards=original;}
});
