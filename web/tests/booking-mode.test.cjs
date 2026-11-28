const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm'),{build}=require('esbuild');
const collect=(node,predicate)=>{if(!node||typeof node!=='object')return[];return[...(predicate(node)?[node]:[]),...[node.props?.children].flat(Infinity).flatMap(child=>collect(child,predicate))];};
test('Switching booking modes retains the selection boundary and does not refetch catalog or hide the picker',async()=>{
  const React=require('react'),{randomUUID}=require('node:crypto'),serviceId=randomUUID(),branchId=randomUUID(),user={id:randomUUID(),sessionId:randomUUID()},calls=[];
  let params=new URLSearchParams({serviceId}),activeFiber,cursor;
  const fiber=()=>({state:[],effects:[],pending:[]}),root=fiber(),selection=fiber();
  const react={...React,useState(initial){const owner=activeFiber,index=cursor++;if(!(index in owner.state))owner.state[index]=typeof initial==='function'?initial():initial;return[owner.state[index],next=>{owner.state[index]=typeof next==='function'?next(owner.state[index]):next;}];},useEffect(callback,deps){const owner=activeFiber,index=cursor++,previous=owner.effects[index];if(!previous||deps.some((value,i)=>!Object.is(value,previous.deps[i])))owner.pending.push(()=>{previous?.cleanup?.();owner.effects[index]={deps,cleanup:callback()};});}};
  react.useLayoutEffect=react.useEffect;
  const Single=()=>null,Recurring=()=>null,Picker=()=>null;
  const built=await build({entryPoints:[path.resolve(__dirname,'../src/pages/Customer/CustomerBooking.jsx')],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic',plugins:[{name:'booking-switch-fixture',setup(builder){builder.onResolve({filter:/\/(CustomerShell|publicCatalogApi|PublicDetailParts|authStore|CustomerBookingForm|CustomerRecurringForm|BookingModePicker)(\.jsx?)?$/},args=>({path:'fixture-'+path.basename(args.path).replace(/\.jsx?$/,''),external:true}));}}]});
  const fixture={
    'fixture-CustomerShell':{CustomerShell:()=>null},'fixture-PublicDetailParts':{DetailState:()=>null},'fixture-authStore':{useAuthStore:selector=>selector({user})},
    'fixture-publicCatalogApi':{publicCatalogApi:{service:async id=>{calls.push('service');return{id,branchId};},branch:async id=>{calls.push('branch');return{id,timezone:'Asia/Ho_Chi_Minh'};}}},
    'fixture-CustomerBookingForm':Single,'fixture-CustomerRecurringForm':Recurring,'fixture-BookingModePicker':Picker,
  },module={exports:{}};
  vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,require:id=>id==='react'?react:id==='react-router-dom'?{...require(id),useSearchParams:()=>[params]}:id in fixture?fixture[id]:require(id),URLSearchParams,console});
  const render=(owner,component,props={})=>{activeFiber=owner;cursor=0;return component(props);};
  const rootTree=render(root,module.exports.default),initial=collect(rootTree,node=>node.props?.serviceId===serviceId&&node.props?.onLockChange)[0];
  render(selection,initial.type,initial.props);selection.pending.splice(0).forEach(effect=>effect());await new Promise(setImmediate);let tree=render(selection,initial.type,initial.props);assert.equal(tree.props.loading,false);assert.deepEqual(calls,['service','branch']);assert.equal(collect(tree,node=>node.type===Picker).length,1);
  params=new URLSearchParams({serviceId,repeat:'1'});const next=collect(render(root,module.exports.default),node=>node.props?.serviceId===serviceId&&node.props?.onLockChange)[0];assert.equal(next.key,initial.key);
  tree=render(selection,next.type,next.props);selection.pending.splice(0).forEach(effect=>effect());await new Promise(setImmediate);assert.equal(tree.props.loading,false);assert.equal(collect(tree,node=>node.type===Picker).length,1);assert.equal(collect(tree,node=>node.type===Recurring).length,1);assert.deepEqual(calls,['service','branch']);
  params=new URLSearchParams({serviceId});const back=collect(render(root,module.exports.default),node=>node.props?.serviceId===serviceId&&node.props?.onLockChange)[0];assert.equal(back.key,initial.key);tree=render(selection,back.type,back.props);assert.equal(collect(tree,node=>node.type===Single).length,1);assert.equal(tree.props.loading,false);
  user.sessionId=randomUUID();const changed=collect(render(root,module.exports.default),node=>node.props?.serviceId===serviceId&&node.props?.onLockChange)[0];assert.notEqual(changed.key,initial.key);
});
test('Booking mode links preserve selected service/combo, expose recurring mode and respect pending command locks',async()=>{
  const built=await build({entryPoints:[path.resolve(__dirname,'../src/components/booking/BookingModePicker.jsx')],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic',loader:{'.css':'empty'}}),module={exports:{}};
  vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,require,URLSearchParams});const Picker=module.exports.default;
  for(const selection of [{serviceId:'service-id'},{comboId:'combo-id'}])for(const recurring of [false,true]){
    const tree=Picker({...selection,recurring,locked:false}),links=collect(tree,node=>typeof node.props?.to==='string');assert.equal(links.length,2);
    links.forEach((link,index)=>{const url=new URL(link.props.to,'https://test.invalid');assert.equal(url.pathname,'/customer/book');for(const [key,value]of Object.entries(selection))assert.equal(url.searchParams.get(key),value);assert.equal(url.searchParams.get('repeat'),index===1?'1':null);assert.equal(link.props['aria-current'],recurring===(index===1)?'page':undefined);});
    const lockedLinks=collect(Picker({...selection,recurring,locked:true}),node=>typeof node.props?.to==='string');for(const link of lockedLinks){let prevented=false;link.props.onClick({preventDefault(){prevented=true;}});assert.equal(prevented,true);assert.equal(link.props['aria-disabled'],true);}
  }
});
