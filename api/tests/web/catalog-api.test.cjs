const {test}=require('node:test'),assert=require('node:assert/strict'),{harness,envelope,settle}=require('../backend/web-auth-harness.cjs');
test('Catalog adapters encode parent IDs, preserve zero/Decimal strings and actual server page metadata',async()=>{
 const h=harness();h.setSession(envelope());const c=h.api.categoriesApi,s=h.api.servicesApi,v=h.api.variantsApi;
 const cases=[
  [()=>c.list('b/x',{page:2,limit:1,search:'Tóc & da'}),'/services/categories/business/b%2Fx/manage?page=2&limit=1&search=T%C3%B3c+%26+da','GET'],
  [()=>c.getById('b','c/x'),'/services/categories/business/b/c%2Fx','GET'],
  [()=>c.create('b',{name:'Tóc',slug:'toc'}),'/services/categories/business/b','POST',{name:'Tóc',slug:'toc'}],
  [()=>c.update('b','c',{name:'Da'}),'/services/categories/business/b/c','PATCH',{name:'Da'}],
  [()=>c.remove('b','c'),'/services/categories/business/b/c','DELETE'],
  [()=>s.list('br/x',{page:3,minPrice:'0',maxPrice:'999999999999.99',search:'',sort:'price-asc',categoryId:'cat'}),'/services/branch/br%2Fx/manage?page=3&limit=20&categoryId=cat&minPrice=0&maxPrice=999999999999.99&sort=price-asc','GET'],
  [()=>s.getById('s/x'),'/services/s%2Fx/manage','GET'],
  [()=>s.create('br',{name:'A',categoryId:'cat',price:'0',durationMinutes:1}),'/services/branch/br','POST',{name:'A',categoryId:'cat',price:'0',durationMinutes:1}],
  [()=>s.update('s',{price:'999999999999.99'}),'/services/s','PATCH',{price:'999999999999.99'}],
  [()=>s.remove('s'),'/services/s','DELETE'],
  [()=>v.list('s/x',{page:2,limit:1}),'/services/s%2Fx/variants/manage?page=2&limit=1','GET'],
  [()=>v.create('s',{code:'LONG',price:'99.99'}),'/services/s/variants','POST',{code:'LONG',price:'99.99'}],
  [()=>v.update('s','v/x',{active:false}),'/services/s/variants/v%2Fx','PATCH',{active:false}],
  [()=>v.remove('s','v'),'/services/s/variants/v','DELETE'],
 ];for(const [operation,path,method,body] of cases){const promise=operation();await settle();const index=h.calls.length-1,call=h.calls[index],url=new URL(call.url);assert.equal(url.pathname+url.search,'/api/v1'+path);assert.equal(call.config.method||'GET',method);assert.deepEqual(call.config.body===undefined?undefined:JSON.parse(call.config.body),body);const result={items:[],total:37,page:2,limit:1};h.reply(index,200,result);assert.deepEqual(JSON.parse(JSON.stringify(await promise)),result);}
});
