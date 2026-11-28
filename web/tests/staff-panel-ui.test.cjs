const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm'),React=require('react'),{build}=require('esbuild');
const find=(node,predicate)=>{if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of [node.props?.children,node.props?.footer].flat(Infinity)){const result=find(child,predicate);if(result)return result;}return null;};
async function harness(file){
  const resource={allowed:true,ready:true,busy:false,loading:false,key:'scope',value:null,error:'',canEdit:()=>resource.ready&&!resource.busy,reload:()=>{resource.reloads++;},reloads:0,clearMutationError(){},mutate:async operation=>{await operation();return true;}},auth={user:{id:'owner',sessionId:'session'},contextRevision:0},writes=[],state=[],refs=[];let cursor=0,refCursor=0;
  const built=await build({entryPoints:[path.resolve(__dirname,'../src/components/staff/'+file)],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic',loader:{'.css':'empty'},define:{'import.meta.env':'{}'},plugins:[{name:'panel-fixture',setup(builder){builder.onResolve({filter:/\/(useStaffResource|authStore|apiClient)(\.js)?$/},args=>({path:args.path.includes('useStaffResource')?'fixture-resource':args.path.includes('authStore')?'fixture-auth':'fixture-api',external:true}));}}]});
  const react={...React,useState(initial){const index=cursor++;if(!(index in state))state[index]=typeof initial==='function'?initial():initial;return[state[index],next=>{state[index]=typeof next==='function'?next(state[index]):next;}];},useRef(initial){const index=refCursor++;return refs[index]??(refs[index]={current:initial});}};
  const useAuthStore=selector=>selector(auth);useAuthStore.getState=()=>auth;
  const module={exports:{}},api={staffApi:{createTimeOff:async(...args)=>writes.push(args),updateTimeOff:async(...args)=>writes.push(args)},servicesApi:{}};
  vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,require:id=>id==='react'?react:id==='fixture-resource'?{useStaffResource:()=>resource}:id==='fixture-auth'?{useAuthStore}:id==='fixture-api'?api:require(id),URL,URLSearchParams,console});
  return{resource,auth,writes,state,render(props={}){cursor=0;refCursor=0;return module.exports.default({businessId:'business',branchId:'branch',staffId:'staff',...props});}};
}
test('Service search keeps the form/results mounted while loading, blocks writes and clears retained data on session change',async()=>{
  const h=await harness('StaffServicesPanel.jsx');h.resource.value={assigned:{items:[],total:0,limit:20},candidates:{items:[{id:'service',name:'Fixture haircut',price:'150000',durationMinutes:30}],total:1,limit:20}};
  let tree=h.render();const form=find(tree,node=>node.type==='form');form.props.onSubmit({preventDefault(){}});assert.equal(h.resource.reloads,0);
  const field=find(tree,node=>node.props?.label==='Tìm dịch vụ để gán');field.props.children.props.onChange({target:{value:'hair'}});tree=h.render();find(tree,node=>node.type==='form').props.onSubmit({preventDefault(){}});assert.equal(h.state[0].search,'hair');
  h.resource.ready=false;h.resource.loading=true;h.resource.value=null;tree=h.render();assert.ok(find(tree,node=>node.type==='form'));assert.ok(find(tree,node=>node.props?.children==='Fixture haircut'));assert.equal(find(tree,node=>node.props?.children==='Gán dịch vụ').props.disabled,true);assert.equal(find(tree,node=>node.props?.label==='Tìm dịch vụ để gán').props.children.props.disabled,true);
  h.auth.user={id:'owner',sessionId:'replacement'};tree=h.render();assert.equal(find(tree,node=>node.props?.children==='Fixture haircut'),null);
  h.resource.allowed=false;tree=h.render();assert.equal(find(tree,node=>node.type==='form'),null);
});
test('Time off opens a dedicated editor, validates range and saves exact Vietnam instants',async()=>{
  const h=await harness('StaffTimeOffPanel.jsx');h.resource.value={items:[],total:0,limit:20};let tree=h.render();assert.equal(find(tree,node=>node.props?.title==='Thêm lịch nghỉ').props.open,false);
  find(tree,node=>node.props?.children==='Thêm lịch nghỉ'&&node.props?.onClick).props.onClick();tree=h.render();assert.equal(find(tree,node=>node.props?.title==='Thêm lịch nghỉ').props.open,true);
  const set=(label,value)=>{tree=h.render();find(tree,node=>node.props?.label===label).props.children.props.onChange({target:{value}});};
  set('Bắt đầu nghỉ','2026-11-01T08:00');set('Đi làm lại','2026-11-01T07:00');tree=h.render();await find(tree,node=>node.props?.id==='staff-time-off-form').props.onSubmit({preventDefault(){}});assert.equal(h.writes.length,0);
  set('Đi làm lại','2026-11-01T12:00');set('Lý do nghỉ',' Nghỉ phép ');tree=h.render();await find(tree,node=>node.props?.id==='staff-time-off-form').props.onSubmit({preventDefault(){}});assert.equal(h.writes.length,1);assert.equal(h.writes[0][1].startsAt,'2026-11-01T08:00:00.000+07:00');assert.equal(h.writes[0][1].endsAt,'2026-11-01T12:00:00.000+07:00');assert.equal(h.writes[0][1].reason,'Nghỉ phép');tree=h.render();assert.equal(find(tree,node=>node.props?.title==='Thêm lịch nghỉ').props.open,false);
});
