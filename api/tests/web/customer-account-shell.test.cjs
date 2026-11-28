const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {load,web,find}=require('./presentation-harness.cjs');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function mount(file,{api={},state,location={pathname:'/customer/profile',search:'',hash:''}}={}){
 state??={user:{id:'customer-a',sessionId:'session-a',sessionType:'customer',fullName:'Khách A'},isAuthenticated:()=>true,can:()=>true};
 const values=[],refs=[],effects=[],routes=[];let cursor=0,refCursor=0,effectCursor=0,pending=[];
 const module=await load(path.join(web,file),{state,api,sessionGeneration:{captureSessionGeneration:()=>state.generation??0,isSessionGenerationCurrent:x=>x===(state.generation??0),assertSessionGeneration:x=>{if(x!==(state.generation??0))throw Object.assign(Error('stale'),{code:'STALE_SESSION'});}},reactOverrides:{useState:initial=>{const i=cursor++;if(!(i in values))values[i]=typeof initial==='function'?initial():initial;return[values[i],v=>values[i]=typeof v==='function'?v(values[i]):v];},useRef:initial=>refs[refCursor++]??(refs[refCursor-1]={current:initial}),useEffect:(fn,deps)=>{const i=effectCursor++,old=effects[i];if(!old||deps.some((x,j)=>!Object.is(x,old.deps[j])))pending.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});},useMemo:fn=>fn()},routerOverrides:{useLocation:()=>location,useNavigate:()=> (to,options)=>routes.push({to,options})},toast:{success(){},error(){}},globals:{window:{matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>fn()}}});
 return{state,module,routes,render(props={}){cursor=refCursor=effectCursor=0;pending=[];const tree=(module.default??module.CustomerShell??module.SaveServiceButton)(props);return tree?.type?.name==='CustomerShellContent'?tree.type(tree.props):tree;},flush(){pending.forEach(fn=>fn());pending=[];},dispose(){effects.forEach(x=>x?.cleanup?.());}};
}
exports.mount=mount;exports.settle=settle;
test('account shell selectively retains OLD navigation and profile reuses the current supported form',async()=>{
 const h=await mount('src/components/layout/CustomerShell.jsx');let tree=h.render();const button=find(tree,n=>n.type==='button'&&n.props['aria-controls']==='customer-account-panel');button.props.onClick();tree=h.render();const dialog=find(tree,n=>n.props?.role==='dialog');assert.ok(dialog);assert.equal(dialog.props['aria-modal'],'true');const navigation=find(tree,n=>n.type?.name==='AccountNavigation');const shared=navigation.type(navigation.props);const serialized=JSON.stringify([tree,shared.type(shared.props)],(key,value)=>key==='type'&&value?._context?'ContextProvider':value);for(const route of ['profile','saved','bookings','recurring','notifications'])assert.ok(serialized.includes('/customer/'+route));for(const forbidden of ['vouchers','benefits','reviews','security','chat'])assert.ok(!serialized.includes('/customer/'+forbidden));
 const profile=await mount('src/pages/Customer/CustomerProfile.jsx');const wrapped=profile.render();assert.equal(wrapped.type.name,'CustomerShell');assert.equal(wrapped.props.children.type.name,'ProfileSettings');
});
test('profile updates only supported fields and hides a previous session while the replacement read is pending',async()=>{
 const reads=[],writes=[];const h=await mount('src/pages/ProfileSettings.jsx',{api:{usersApi:{getMe:()=>new Promise(resolve=>reads.push(resolve)),updateMe:async body=>{writes.push(body);return{...body,id:'customer-a'};}}}});
 h.render();h.flush();reads[0]({fullName:'Khách A',phone:'0901234567',address:'HCM',dateOfBirth:'2000-01-02'});await settle();let tree=h.render();const form=find(tree,n=>n.type==='form');await form.props.onSubmit({preventDefault(){}});assert.deepEqual(Object.keys(writes[0]).sort(),['address','dateOfBirth','fullName','phone']);assert.equal(writes[0].fullName,'Khách A');h.state.user={...h.state.user,id:'customer-b',sessionId:'session-b'};assert.ok(!JSON.stringify(h.render()).includes('Khách A'));h.dispose();
});

const {randomUUID}=require('node:crypto');
async function savedSetup(){
 let generation=0,onCheck=()=>{};const calls=[],state={user:{id:randomUUID(),sessionId:randomUUID(),sessionType:'customer'},isAuthenticated:()=>true,can:()=>true};
 const transport=Object.fromEntries(['get','post','delete'].map(method=>[method,(...args)=>new Promise((resolve,reject)=>calls.push({method,args,resolve,reject}))]));
 const m=await load(path.join(web,'src/api/customerSavedApi.js'),{state,api:{api:transport},sessionGeneration:{captureSessionGeneration:()=>generation,assertSessionGeneration:x=>{onCheck();if(x!==generation)throw Object.assign(Error('stale'),{code:'STALE_SESSION'});}}});
 return{api:m.customerSavedApi,state,calls,advance:()=>generation++,onCheck:fn=>onCheck=fn};
}
test('saved API sends real bounded own-list/status/save/remove requests and verifies mutation receipts',async()=>{
 const h=await savedSetup(),id=randomUUID();let pending=h.api.status(id);assert.equal(h.calls[0].args[0],'/saved-services/status?serviceIds='+id);h.calls[0].resolve({items:[{serviceId:id,saved:false}]});assert.equal((await pending).saved,false);
 pending=h.api.set(id,true);assert.equal(h.calls[1].method,'post');assert.deepEqual(JSON.parse(JSON.stringify(h.calls[1].args)),['/saved-services',{serviceId:id}]);h.calls[1].resolve({serviceId:id,saved:true});assert.equal((await pending).saved,true);
 pending=h.api.set(id,false);assert.equal(h.calls[2].method,'delete');assert.equal(h.calls[2].args[0],'/saved-services/'+id);h.calls[2].resolve({serviceId:id,saved:false});await pending;
 pending=h.api.list({page:2,limit:10});assert.equal(h.calls[3].args[0],'/saved-services?page=2&limit=10');h.calls[3].resolve({items:[],total:10,page:2,limit:10});await pending;
 pending=h.api.set(id,true);h.calls[4].resolve({serviceId:id,saved:false});await settle();h.calls[5].resolve({items:[{serviceId:id,saved:false}]});await assert.rejects(pending,/chưa khớp/);
 assert.throws(()=>h.api.list({page:0}));assert.throws(()=>h.api.status('invalid'));assert.equal(h.calls.length,6);
});
test('saved requests reject guests/management and discard responses after session transitions',async()=>{
 const h=await savedSetup(),id=randomUUID();h.state.user.sessionType='salon';await assert.rejects(h.api.status(id));assert.equal(h.calls.length,0);h.state.user.sessionType='customer';h.state.isAuthenticated=()=>false;await assert.rejects(h.api.list());assert.equal(h.calls.length,0);h.state.isAuthenticated=()=>true;
 let pending=h.api.set(id,true);h.advance();h.calls[0].resolve({serviceId:id,saved:true});await assert.rejects(pending,e=>e.code==='STALE_SESSION');
 pending=h.api.list();h.state.user={...h.state.user,id:randomUUID(),sessionId:randomUUID()};h.calls[1].resolve({items:[],total:0,page:1,limit:10});await assert.rejects(pending,e=>e.code==='STALE_SESSION');
});
test('Save button preserves the exact guest URL, prevents card navigation, and never requests a guest save',async()=>{
 const calls=[],h=await mount('src/components/public/SaveServiceButton.jsx',{api:{api:{get:()=>calls.push('get'),post:()=>calls.push('post')}},state:{user:null,isAuthenticated:()=>false,can:()=>false},location:{pathname:'/explore',search:'?serviceQuery=Hair&page=2',hash:'#services'}});
 const tree=h.render({serviceId:randomUUID()});h.flush();let prevented=0;await find(tree,n=>n.type==='button').props.onClick({preventDefault(){prevented++;},stopPropagation(){prevented++;}});assert.equal(prevented,2);assert.equal(calls.length,0);assert.equal(new URLSearchParams(h.routes[0].to.split('?')[1]).get('from'),'/explore?serviceQuery=Hair&page=2#services');h.dispose();
});
test('Save button waits for actual receipts, blocks double clicks, and exposes failed saves without false success',async()=>{
 const calls=[],id=randomUUID(),h=await mount('src/components/public/SaveServiceButton.jsx',{api:{api:{get:()=>new Promise(resolve=>calls.push({resolve})),post:()=>new Promise((resolve,reject)=>calls.push({resolve,reject})),delete:()=>new Promise(resolve=>calls.push({resolve}))}}});
 const props={serviceId:id},event={preventDefault(){},stopPropagation(){}};h.render(props);h.flush();calls[0].resolve({items:[{serviceId:id,saved:false}]});await settle();let tree=h.render(props),button=find(tree,n=>n.type==='button');const pending=button.props.onClick(event);await button.props.onClick(event);assert.equal(calls.length,2);assert.equal(find(h.render(props),n=>n.type==='button').props['aria-pressed'],false);calls[1].reject(Object.assign(Error('offline'),{status:400}));await pending;tree=h.render(props);assert.equal(find(tree,n=>n.type==='button').props['aria-pressed'],false);assert.equal(find(tree,n=>n.props?.role==='alert').props.children,'offline');
 await find(tree,n=>n.type==='button').props.onClick(event);h.render(props);h.flush();calls[2].resolve({items:[{serviceId:id,saved:false}]});await settle();tree=h.render(props);const save=find(tree,n=>n.type==='button').props.onClick(event);calls[3].resolve({serviceId:id,saved:true});await save;assert.equal(find(h.render(props),n=>n.type==='button').props['aria-pressed'],true);
 const unsave=find(h.render(props),n=>n.type==='button').props.onClick(event);h.state.generation=1;calls[4].resolve({serviceId:id,saved:false});await unsave;assert.equal(find(h.render(props),n=>n.type==='button').props['aria-pressed'],false);assert.ok(!find(h.render(props),n=>n.props?.role==='alert'));h.dispose();
});
test('saved list paginates own data, removes via API, retreats from an emptied last page and hides old account data',async()=>{
 const calls=[],id=randomUUID(),h=await mount('src/pages/Customer/CustomerSaved.jsx',{api:{api:{get:url=>new Promise(resolve=>calls.push({url,resolve})),delete:url=>new Promise((resolve,reject)=>calls.push({url,resolve,reject}))}}});
 h.render();h.flush();calls[0].resolve({items:[{serviceId:id,service:{id,name:'Own saved service',price:'150000.00',durationMinutes:30}}],total:11,page:1,limit:10});await settle();let tree=h.render();assert.ok(JSON.stringify(tree).includes('Own saved service'));find(tree,n=>(n.type==='button'||n.type?.name==='Button')&&require('./presentation-harness.cjs').hasLabel(n,'Trang sau')).props.onClick();h.render();h.flush();assert.ok(calls[1].url.endsWith('page=2&limit=10'));calls[1].resolve({items:[{serviceId:id,service:{id,name:'Last service',price:'150000.00',durationMinutes:30}}],total:11,page:2,limit:10});await settle();tree=h.render();let pending=find(tree,n=>(n.type==='button'||n.type?.name==='Button')&&require('./presentation-harness.cjs').hasLabel(n,'Bỏ lưu')).props.onClick();assert.equal(calls[2].url,'/saved-services/'+id);calls[2].resolve({serviceId:id,saved:false});await pending;h.render();h.flush();calls[3].resolve({items:[],total:10,page:2,limit:10});await settle();h.render();h.flush();assert.ok(calls[4].url.endsWith('page=1&limit=10'));calls[4].resolve({items:[],total:0,page:1,limit:10});await settle();h.render();h.state.user={...h.state.user,id:'customer-b',sessionId:'session-b'};assert.ok(!JSON.stringify(h.render()).includes('Bạn chưa lưu'));h.dispose();
});
test('lost acknowledgement is reconciled by authoritative read and publishes verified status to all subscribers',async()=>{
 const h=await savedSetup(),id=randomUUID(),a=[],b=[];const stop=h.api.subscribe(value=>a.push(value));h.api.subscribe(value=>b.push(value));
 const first=h.api.set(id,true),second=h.api.set(id,true);assert.equal(h.calls.length,1);h.calls[0].reject(Error('lost ACK'));await settle();assert.equal(h.calls[1].args[0],'/saved-services/status?serviceIds='+id);assert.equal(a.length,0);h.calls[1].resolve({items:[{serviceId:id,saved:true}]});assert.equal((await first).saved,true);assert.equal((await second).saved,true);assert.equal(a.length,1);assert.equal(b.length,1);stop();
 const pending=h.api.set(id,false);h.calls[2].resolve({serviceId:id,saved:false});await pending;assert.equal(a.length,1);assert.equal(b.length,2);
});
test('a status read started before a save cannot publish its stale answer',async()=>{
 const h=await savedSetup(),id=randomUUID(),read=h.api.status(id),write=h.api.set(id,true);h.calls[1].resolve({serviceId:id,saved:true});await write;h.calls[0].resolve({items:[{serviceId:id,saved:false}]});await settle();assert.equal(h.calls.length,3);h.calls[2].resolve({items:[{serviceId:id,saved:true}]});assert.equal((await read).saved,true);
});
test('lost ACK with uncommitted state or failed reconciliation never publishes success',async()=>{
 const h=await savedSetup(),id=randomUUID(),events=[];h.api.subscribe(value=>events.push(value));let pending=h.api.set(id,true);h.calls[0].reject(Error('lost ACK'));await settle();h.calls[1].resolve({items:[{serviceId:id,saved:false}]});await assert.rejects(pending,/lost ACK/);assert.equal(events.length,0);
 pending=h.api.set(id,true);h.calls[2].reject(Error('offline'));await settle();h.calls[3].reject(Error('read unavailable'));await assert.rejects(pending,/read unavailable/);assert.equal(events.length,0);
});
test('Customer return allowlist preserves public discovery intent and rejects remote, malformed and workspace targets',async()=>{
 const {sessionReturnPath}=await import(require('node:url').pathToFileURL(require('../workspace.cjs').webPath("src/utils/registrationIntent.js")).href),user={sessionType:'customer'},id=randomUUID();
 for(const from of ['/','/?category=hair#services','/explore?serviceQuery=Hair&page=2#services',...['services','branches','businesses','staff'].map(kind=>'/explore/'+kind+'/'+id+'?tab=info#details'),'/customer/profile','/customer/saved?page=2'])assert.equal(sessionReturnPath(user,{state:{from}}),from);
 for(const from of ['//evil.invalid','https://evil.invalid','javascript:alert(1)','/\\evil.invalid','/admin','/salon/services','/explore/services/not-uuid','/explore/unknown/'+id,'/explore/services/'+id+'/extra','/explore/../../admin','/%2f%2fevil.invalid'])assert.equal(sessionReturnPath(user,{state:{from}}),'/customer/bookings');
 assert.equal(sessionReturnPath({sessionType:'salon'},{state:{from:'/explore'}}),'/salon');
});
test('new account routes retain role/permission guards and public Customer entry points to profile',async()=>{
 const h=await mount('src/App.jsx');const tree=h.module.AppRoutes();for(const [route,permission]of [['profile','account.self'],['saved','customer.saved']]){const element=find(tree,n=>n.props?.path==='/customer/'+route).props.element;assert.equal(element.props.role,'customer');assert.equal(element.props.permission,permission);}
 const chrome=await require('./catalog-harness.cjs').catalogHarness('src/components/public/PublicChrome.jsx','CustomerAccountMenu',{testExports:['CustomerAccountMenu'],routerOverrides:{useLocation:()=>({pathname:'/',search:'',hash:''}),useNavigate:()=>()=>{}}});const cp={user:chrome.state.user};let result=chrome.render(cp);find(result,n=>n.props?.['aria-expanded']===false).props.onClick();result=chrome.render(cp);const shared=find(result,n=>n.type?.name==='AccountMenuLinks');assert.ok(shared);assert.ok(find(shared.type(shared.props),n=>n.props?.to==='/customer/profile'));chrome.dispose();
});
test('account transition during a lost ACK forbids reconciliation under the replacement credentials',async()=>{
 const h=await savedSetup(),id=randomUUID(),pending=h.api.set(id,true);h.advance();h.calls[0].reject(Error('lost ACK'));await assert.rejects(pending,e=>e.code==='STALE_SESSION');assert.equal(h.calls.length,1);
});
test('Customer redirect tolerates optional hash and preserves it when supplied',async()=>{
 const h=await mount('src/App.jsx',{state:{user:null,isAuthenticated:()=>false,can:()=>false},location:{pathname:'/customer/saved',search:'?page=2'}});assert.equal(h.module.ProtectedRoute({role:'customer'}).props.state.from,'/customer/saved?page=2');
});
test('committed A response switching to B between inner resolution and publication rejects without any B event',async()=>{
 const h=await savedSetup(),id=randomUUID(),a=[],b=[];h.api.subscribe(event=>a.push(event));
 const pending=h.api.set(id,true);let switched=false;
 h.onCheck(()=>{if(!switched){switched=true;queueMicrotask(()=>{h.advance();h.state.user={...h.state.user,id:randomUUID(),sessionId:randomUUID()};h.api.subscribe(event=>b.push(event));});}});
 h.calls[0].resolve({serviceId:id,saved:true});await assert.rejects(pending,e=>e.code==='STALE_SESSION');assert.equal(a.length,0);assert.equal(b.length,0);assert.equal(h.calls.length,1);
});
test('status waiting for an A mutation rechecks original ownership before any GET after B replaces A',async()=>{
 const h=await savedSetup(),id=randomUUID(),write=h.api.set(id,true),read=h.api.status(id);
 const checkedWrite=assert.rejects(write,e=>e.code==='STALE_SESSION'),checkedRead=assert.rejects(read,e=>e.code==='STALE_SESSION');
 h.advance();h.state.user={...h.state.user,id:randomUUID(),sessionId:randomUUID()};h.calls[0].resolve({serviceId:id,saved:true});await Promise.all([checkedWrite,checkedRead]);assert.equal(h.calls.length,1);
});
test('saved subscriptions carry ownership and reject stale A events even when generation alone is unchanged',async()=>{
 const h=await savedSetup(),id=randomUUID(),a=[],b=[];const context={lease:0,userId:h.state.user.id,sessionId:h.state.user.sessionId};h.api.subscribe(event=>a.push(event));
 let pending=h.api.set(id,true);h.calls[0].resolve({serviceId:id,saved:true});await pending;assert.equal(a.length,1);assert.equal(a[0].userId,context.userId);assert.equal(a[0].sessionId,context.sessionId);assert.equal(a[0].lease,context.lease);
 h.state.user={...h.state.user,id:randomUUID(),sessionId:randomUUID()};h.api.subscribe(event=>b.push(event));pending=h.api.set(id,false);h.calls[1].resolve({serviceId:id,saved:false});await pending;assert.equal(a.length,1);assert.equal(b.length,1);assert.equal(b[0].userId,h.state.user.id);
});
test('standalone saved page safely skips subscription for guest, management and revoked Customer eligibility',async()=>{
 for(const state of [
  {user:null,isAuthenticated:()=>false,can:()=>false},
  {user:{id:'owner',sessionId:'owner-session',sessionType:'salon'},isAuthenticated:()=>true,can:()=>true},
  {user:{id:'customer',sessionId:'customer-session',sessionType:'customer'},isAuthenticated:()=>true,can:()=>false},
 ]){
  const calls=[],h=await mount('src/pages/Customer/CustomerSaved.jsx',{state,api:{api:{get:()=>{calls.push('get');return Promise.resolve({});}}}});
  h.render();assert.doesNotThrow(()=>h.flush());await settle();const tree=h.render();assert.equal(calls.length,0);assert.ok(find(tree,n=>n.props?.role==='alert'));h.dispose();
 }
});
