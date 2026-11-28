const {test}=require('node:test'),assert=require('node:assert/strict'),{isPrivateRequest}=require('./customer-auth-oracle.cjs');
test('Owner-denial and reload assertions reject saved-services/bookings leaks even without a Bearer header',()=>{
 for(const path of ['/api/v1/saved-services','/api/v1/bookings/mine','/api/v1/bookings/next','/api/v1/notifications','/api/v1/recurring','/api/v1/users/me/profile','/api/v1/reviews/mine','/api/v1/reports/owner','/api/v1/admin/users','/api/v1/auth/context'])assert.equal(isPrivateRequest({path,method:'GET',bearer:false,status:200}),true,path);
 assert.equal(isPrivateRequest({path:'/api/v1/auth/refresh',method:'POST',bearer:false,status:200}),true);assert.equal(isPrivateRequest({path:'/api/v1/unknown-route',method:'GET',bearer:false,status:200}),true);
});
test('known anonymous bootstrap calls are distinguished from any unexpected authenticated request',()=>{
 for(const row of [{path:'/api/v1/services',method:'GET',bearer:false},{path:'/api/v1/services/categories',method:'GET',bearer:false},{path:'/api/v1/combos',method:'GET',bearer:false},{path:'/api/v1/auth/login',method:'POST',bearer:false}]){assert.equal(isPrivateRequest(row),false);assert.equal(isPrivateRequest({...row,bearer:true}),true);assert.equal(isPrivateRequest({...row,bearer:undefined}),true);}
 assert.equal(isPrivateRequest(null),true);assert.equal(isPrivateRequest({path:'/api/v1/services',method:'DELETE',bearer:false}),true);
});
test('actual preview host records held private dispatches before Owner-denial/reload checkpoints rather than waiting for replies',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),filename=path.resolve(__dirname,'customer-browser-host.cjs');
 for(const target of ['/api/v1/saved-services','/api/v1/bookings/mine']){let handler,release;const closed=[],fakePage={setDefaultTimeout(){},on(){},addInitScript:async()=>{},isClosed:()=>false,waitForLoadState:async()=>{},evaluate:async()=>[]},fakeBrowser={newContext:async()=>({newPage:async()=>fakePage}),close:async()=>closed.push('browser')},server={listen:(_p,_h,ready)=>ready(),close:done=>{closed.push('server');done();}},module={exports:{}},fetch=()=>new Promise(resolve=>{release=resolve;});
  const mocks={'node:fs':{readFileSync:()=>JSON.stringify({scope:'mvp48_api_preview_20261016a'}),existsSync:()=>false,writeFileSync(){}},'node:http':{createServer:fn=>{handler=fn;return server;}},'node:module':{createRequire:()=>()=>({chromium:{launch:async()=>fakeBrowser}})}};
  vm.runInNewContext('(function(require,module,exports,__dirname){'+fs.readFileSync(filename,'utf8')+'\n})',{Buffer,URL,AbortSignal,fetch})(name=>mocks[name]??require(name),module,module.exports,__dirname);
  const host=await module.exports.host('held-test'),response={writeHead(){},setHeader(){},end(){}},request={url:target,method:'GET',headers:{},async *[Symbol.asyncIterator](){}},pending=handler(request,response);
  assert.equal(host.requests.length,1);assert.equal(host.requests[0].status,null);assert.equal(host.requests[0].completed,false);assert.equal(isPrivateRequest(host.requests[0]),true,target);
  for(let n=0;n<10&&!release;n++)await Promise.resolve();assert.equal(typeof release,'function');release(new Response('{}'));await pending;assert.equal(host.requests[0].status,200);assert.equal(host.requests[0].completed,true);await host.cleanup();assert.deepEqual(closed,['browser','server']);
 }
});
test('actual host always closes browser and server if idle waiting or abort-record collection fails',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),filename=path.resolve(__dirname,'customer-browser-host.cjs');
 for(const stage of ['idle','records']){const closed=[],fakePage={setDefaultTimeout(){},on(){},addInitScript:async()=>{},isClosed:()=>false,waitForLoadState:async()=>{if(stage==='idle')throw Error('TEST idle fault');},evaluate:async()=>{throw Error('TEST records fault');}},browser={newContext:async()=>({newPage:async()=>fakePage}),close:async()=>closed.push('browser')},server={listen:(_p,_h,ready)=>ready(),close:done=>{closed.push('server');done();}},module={exports:{}},mocks={'node:fs':{readFileSync:()=>JSON.stringify({scope:'mvp48_api_preview_20261016a'}),existsSync:()=>false,writeFileSync(){}},'node:http':{createServer:()=>server},'node:module':{createRequire:()=>()=>({chromium:{launch:async()=>browser}})}};
  vm.runInNewContext('(function(require,module,exports,__dirname){'+fs.readFileSync(filename,'utf8')+'\n})',{Buffer,URL,AbortSignal})(name=>mocks[name]??require(name),module,module.exports,__dirname);
  const h=await module.exports.host('cleanup-test');await assert.rejects(h.cleanup(),/cleanup failed/);assert.deepEqual(closed,['browser','server']);
 }
});
