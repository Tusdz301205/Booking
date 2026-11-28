const {test}=require('node:test'),assert=require('node:assert/strict');
test('one actual app instance throttles registration and login without trusting forwarded IP',async()=>{
 const {createApp}=await import('../../dist/main.js');const app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const base=await app.getUrl();
  const post=(path,index)=>fetch(base+'/api/v1/auth/'+path,{method:'POST',headers:{'content-type':'application/json','x-forwarded-for':'192.0.2.'+index},body:'{}'});
  for(let i=0;i<5;i++)assert.equal((await post('register',i)).status,400);
  const blocked=await post('register',6);assert.equal(blocked.status,429);assert.ok(blocked.headers.get('retry-after'));
  for(let i=0;i<8;i++)assert.equal((await post('login',i)).status,400);
  assert.equal((await post('login',9)).status,429);
 }finally{await app.close();}
});
