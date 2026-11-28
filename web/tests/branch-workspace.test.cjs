const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const vm=require('node:vm');
const {build}=require('esbuild');
const React=require('react');
const {createStore}=require('zustand/vanilla');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const find=(node,predicate)=>{
  if(!node||typeof node!=='object')return null;
  if(predicate(node))return node;
  for(const child of [node.props?.children].flat(Infinity)){const result=find(child,predicate);if(result)return result;}
  return null;
};

async function harness(sessionStorage){
  const businessId=randomUUID(),branchA=randomUUID(),branchB=randomUUID();
  const state={user:{id:randomUUID(),sessionId:randomUUID(),workspace:'SALON',scopes:[{code:'BUSINESS_OWNER',businessId,branchId:null}]},contextRevision:0,generation:0,tenantId:businessId};
  state.activeContext=()=>({tenantId:state.tenantId,branchId:state.user.scopes.find(scope=>scope.code==='RECEPTIONIST')?.branchId??null});
  state.can=(permission,scope={})=>state.user.scopes.some(role=>role.businessId===(scope.businessId||state.tenantId)&&(role.code==='BUSINESS_OWNER'||['booking.read','change.review'].includes(permission)&&role.branchId===scope.branchId));
  const subscriptions=new Set(),auth=selector=>selector(state);auth.getState=()=>state;auth.subscribe=listener=>{subscriptions.add(listener);return()=>subscriptions.delete(listener);};
  const calls=[],values=[],refs=[],effects=[];let cursor=0,refCursor=0,effectCursor=0,scheduled=[];
  const pending=(method,...args)=>new Promise((resolve,reject)=>calls.push({method,args,resolve,reject}));
  const built=await build({stdin:{contents:"export {default as Workspace,loadWorkspaceBranches} from './src/components/layout/BranchWorkspace.jsx'; export {useBranchWorkspaceStore as store,branchWorkspaceKey} from './src/store/branchWorkspaceStore.js';",resolveDir:path.resolve(__dirname,'..'),loader:'js'},bundle:true,write:false,format:'cjs',platform:'node',jsx:'automatic',packages:'external',loader:{'.css':'empty'},plugins:[{name:'test-scope',setup(b){for(const [filter,name] of [[/\/authStore(?:\.js)?$/,'test-auth'],[/\/apiClient(?:\.js)?$/,'test-api'],[/\/sessionGeneration(?:\.js)?$/,'test-generation']])b.onResolve({filter},()=>({path:name,external:true}));}}]});
  const customRequire=id=>{
    if(id==='test-auth')return {useAuthStore:auth};
    if(id==='test-api')return {branchesApi:{list:(...args)=>pending('list',...args),getById:(...args)=>pending('get',...args)}};
    if(id==='test-generation')return {captureSessionGeneration:()=>state.generation,isSessionGenerationCurrent:value=>value===state.generation};
    if(id==='zustand')return {create:initializer=>{const store=createStore(initializer),hook=selector=>selector(store.getState());return Object.assign(hook,store);}};
    if(id==='react')return {...React,useId:()=> 'test-scope',useState:initial=>{const i=cursor++;if(!(i in values))values[i]=typeof initial==='function'?initial():initial;return [values[i],next=>{values[i]=typeof next==='function'?next(values[i]):next;}];},useRef:initial=>{const i=refCursor++;return refs[i]??(refs[i]={current:initial});},useEffect:(fn,deps)=>{const i=effectCursor++,old=effects[i];if(!old||deps.some((dep,index)=>!Object.is(dep,old.deps[index])))scheduled.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
    return require(id);
  };
  const module={exports:{}};vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,require:customRequire,console,URL,URLSearchParams,...(sessionStorage?{window:{sessionStorage,addEventListener(){}}}:{})});
  const api=module.exports,seen=[];
  const props={businessId,permission:'catalog.manage',title:'Dịch vụ',children:branch=>{seen.push(branch.id);return React.createElement('div',{'data-branch':branch.id});}};
  const h={...api,state,props,seen,calls,businessId,branchA,branchB,
    rows:[{id:branchA,businessId,name:'Chi nhánh A',address:'Địa chỉ A'},{id:branchB,businessId,name:'Chi nhánh B',address:'Địa chỉ B'}],
    render(extra={}){cursor=0;refCursor=0;effectCursor=0;scheduled=[];return api.Workspace({...props,...extra});},
    flush(){const queue=scheduled;scheduled=[];for(const callback of queue)callback();},
    async reply(index,items=h.rows,total=items.length){calls[index].resolve({items,total,page:1,limit:100});await tick();},
    dispose(){for(const effect of effects)effect?.cleanup?.();effects.length=0;values.length=0;refs.length=0;scheduled=[];},
    changeSession(){const previous={...state,user:state.user};state.user={...state.user,sessionId:randomUUID()};state.generation++;for(const listener of subscriptions)listener(state,previous);},
  };
  h.ready=async()=>{h.render();h.flush();await h.reply(0);const tree=h.render();h.flush();return tree;};
  h.picker=tree=>find(tree,node=>node.props?.['aria-label']==='Chọn chi nhánh quản lý');
  return h;
}

test('Branch selection survives a page reload without persisting directory data',async()=>{
  const data=new Map(),storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
  const first=await harness(storage),key=first.branchWorkspaceKey(first.state.user,first.businessId);
  first.store.getState().select(key,first.branchA);
  const reloaded=await harness(storage);
  assert.equal(reloaded.store.getState().selections[key],first.branchA);
  assert.equal(Object.keys(reloaded.store.getState().directories).length,0);
  reloaded.store.getState().reset();
  const cleared=await harness(storage);assert.equal(Object.keys(cleared.store.getState().selections).length,0);
});

test('Multiple branches require a choice before mounting data; selection survives moving to another management page',async()=>{
  const h=await harness();let tree=await h.ready();assert.equal(h.seen.length,0);assert.equal(h.calls.length,1);
  h.picker(tree).props.onChange({target:{value:h.branchB}});tree=h.render();h.flush();assert.equal(h.seen.at(-1),h.branchB);
  h.dispose();tree=h.render({permission:'staff.manage',title:'Chuyên viên'});assert.equal(h.picker(tree).props.value,h.branchB);h.flush();await tick();assert.equal(h.calls.length,1);
  tree=h.render({permission:'staff.manage',title:'Chuyên viên'});h.flush();assert.equal(h.picker(tree).props.value,h.branchB);assert.equal(h.seen.at(-1),h.branchB);
});

test('Single branches select automatically; empty lists never mount management data',async()=>{
  for(const count of [0,1]){const h=await harness();h.render();h.flush();await h.reply(0,h.rows.slice(0,count));h.render();h.flush();const tree=h.render();assert.equal(h.seen.length>0,count===1);assert.equal(h.picker(tree).props.value,count===1?h.branchA:'');}
});

test('Foreign selections and foreign responses are rejected; old callbacks cannot change another tenant selection',async()=>{
  const h=await harness(),tree=await h.ready(),picker=h.picker(tree);picker.props.onChange({target:{value:randomUUID()}});assert.equal(Object.keys(h.store.getState().selections).length,0);
  h.state.contextRevision++;h.state.tenantId=randomUUID();picker.props.onChange({target:{value:h.branchA}});assert.equal(Object.keys(h.store.getState().selections).length,0);
  const other=await harness();other.render();other.flush();await other.reply(0,[{...other.rows[0],businessId:randomUUID()}]);const result=other.render();assert.ok(find(result,node=>node.props?.message?.includes('quyền truy cập')));assert.equal(other.seen.length,0);
});

test('Changing the branch unmounts scoped content; active edits lock changes until released',async()=>{
  const h=await harness();let tree=await h.ready();h.picker(tree).props.onChange({target:{value:h.branchA}});tree=h.render();h.flush();
  const provider=find(tree,node=>typeof node.props?.value==='function'),token=Symbol('edit');provider.props.value(token,true);tree=h.render();h.flush();assert.equal(h.picker(tree).props.disabled,true);
  h.picker(tree).props.onChange({target:{value:h.branchB}});assert.equal(h.store.getState().selections[h.branchWorkspaceKey(h.state.user,h.businessId)],h.branchA);
  provider.props.value(token,false);tree=h.render();h.flush();h.picker(tree).props.onChange({target:{value:h.branchB}});tree=h.render();assert.equal(h.seen.at(-1),h.branchB);
  h.picker(tree).props.onChange({target:{value:''}});const count=h.seen.length;tree=h.render();assert.equal(h.seen.length,count);assert.equal(h.picker(tree).props.value,'');
});

test('Logout/session replacement clears remembered choices and ignores in-flight responses',async()=>{
  const h=await harness();const tree=await h.ready();h.picker(tree).props.onChange({target:{value:h.branchA}});assert.equal(Object.keys(h.store.getState().selections).length,1);assert.equal(Object.keys(h.store.getState().directories).length,1);h.changeSession();assert.equal(Object.keys(h.store.getState().selections).length,0);assert.equal(Object.keys(h.store.getState().directories).length,0);
  const pending=await harness();pending.render();pending.flush();pending.changeSession();await pending.reply(0);pending.render();assert.equal(pending.seen.length,0);
});

test('Branch directory cache expires and revalidates when context or authority changes',async()=>{
  for(const reason of ['expired','context','grants','invalidated']){
    const h=await harness();await h.ready();h.dispose();
    if(reason==='expired')for(const entry of Object.values(h.store.getState().directories))entry.loadedAt=Date.now()-31000;
    if(reason==='context')h.state.contextRevision++;
    if(reason==='grants')h.state.user={...h.state.user,scopes:[...h.state.user.scopes,{code:'BUSINESS_OWNER',businessId:randomUUID(),branchId:null}]};
    if(reason==='invalidated')h.store.getState().invalidateDirectories();
    h.render();h.flush();assert.equal(h.calls.length,2,reason);await h.reply(1);
  }
});

test('Concurrent branch directory reads share one request and verify permission for each caller',async()=>{
  const h=await harness();
  const first=h.loadWorkspaceBranches(h.businessId,h.state.user,'catalog.manage'),second=h.loadWorkspaceBranches(h.businessId,h.state.user,'staff.manage');
  assert.equal(h.calls.length,1);await h.reply(0);const results=await Promise.all([first,second]);assert.equal(results[0].length,2);assert.equal(results[1].length,2);
});

test('All pages of branch options are loaded; receptionist options come only from assigned branches',async()=>{
  const h=await harness();h.render();h.flush();await h.reply(0,[h.rows[0]],101);assert.equal(h.calls[1].args[1],2);await h.reply(1,[h.rows[1]]);let tree=h.render();assert.equal(h.picker(tree).props.children.length,2);assert.ok(h.picker(tree).props.children.every(option=>option.props.value));
  const desk=await harness();desk.state.user.scopes=[{code:'RECEPTIONIST',businessId:desk.businessId,branchId:desk.branchA}];desk.render({permission:'booking.read'});desk.flush();assert.equal(desk.calls[0].method,'get');desk.calls[0].resolve(desk.rows[0]);await tick();assert.equal(desk.calls[1].method,'get');assert.equal(desk.calls[1].args[0],desk.branchA);desk.calls[1].resolve(desk.rows[0]);await tick();desk.render({permission:'booking.read'});desk.flush();tree=desk.render({permission:'booking.read'});assert.equal(desk.picker(tree).props.value,desk.branchA);assert.ok(desk.calls.every(call=>call.method==='get'&&call.args[0]===desk.branchA));
});
