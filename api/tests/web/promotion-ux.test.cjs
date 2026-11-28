const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs');
const text=node=>{if(node==null||typeof node==='boolean')return '';if(typeof node==='string'||typeof node==='number')return String(node);return [node.props?.children].flat(Infinity).map(text).join(' ');};
const selection=(serviceIds=[],comboIds=[])=>({targetMode:'SELECTED',serviceIds,comboIds});
const walk=(tree,predicate)=>{if(!tree||typeof tree!=='object')return null;if(predicate(tree))return tree;for(const child of [tree.props?.children,tree.props?.actions,tree.props?.footer].flat(Infinity)){const found=walk(child,predicate);if(found)return found;}return null;};
const button=(tree,label)=>walk(tree,node=>node.props?.onClick&&require('./presentation-harness.cjs').hasLabel(node,label));

test('saved service/combo targets resolve their real names outside candidate pages without displaying IDs',async()=>{
 const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx','PromotionSelectedTargets');h.state.permissionMode='promotion.manage';const serviceId=randomUUID(),comboId=randomUUID(),branchId=randomUUID(),props={value:selection([serviceId],[comboId])};
 let tree=h.render(props);assert.equal(text(tree).includes(serviceId),false);assert.match(text(tree),/Đang tải tên/);h.flush();assert.equal(h.calls[0].method,'service.getById');assert.equal(h.calls[1].method,'combo.getById');await h.reply(0,{id:serviceId,branchId,name:'Chăm sóc tóc'});await h.reply(1,{id:comboId,branchId,name:'Combo thư giãn'});assert.equal(h.calls[2].method,'branch');assert.equal(h.calls[2].args[0],branchId);await h.reply(2,{id:branchId,businessId:h.businessId});tree=h.render(props);assert.match(text(tree),/Chăm sóc tóc/);assert.match(text(tree),/Combo thư giãn/);for(const id of [serviceId,comboId,branchId])assert.equal(text(tree).includes(id),false);assert.equal(h.calls.length,3);h.dispose();
});

test('unavailable saved targets stay removable by position, without leaking IDs or names from another business',async()=>{
 const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx','PromotionSelectedTargets');h.state.permissionMode='promotion.manage';const first=randomUUID(),second=randomUUID(),foreignBranch=randomUUID(),removed=[],props={value:selection([first],[second]),canEdit:()=>true,onRemove:(...args)=>removed.push(args)};
 h.render(props);h.flush();h.calls[0].reject(Object.assign(Error('Not found '+first),{status:404}));await h.reply(1,{id:second,branchId:foreignBranch,name:'FOREIGN PRIVATE NAME'});await h.reply(2,{id:foreignBranch,businessId:randomUUID()});let tree=h.render(props);assert.equal(text(tree).includes('FOREIGN PRIVATE NAME'),false);assert.equal(text(tree).includes(first),false);assert.equal(text(tree).includes(second),false);assert.match(text(tree),/Không còn khả dụng/);const remove=find(tree,node=>node.props?.['aria-label']==='Gỡ dịch vụ 1');assert.equal(remove.props.disabled,false);remove.props.onClick();assert.deepEqual(removed[0],['serviceIds',first]);h.render({...props,busy:true});remove.props.onClick();assert.equal(removed.length,1);h.dispose();
});

test('saved target lookup validates fixed branch scope before reads and masks late results when selection or session changes',async()=>{
 const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx','PromotionSelectedTargets');h.state.permissionMode='promotion.manage';const first=randomUUID(),second=randomUUID(),props={branchId:h.branchId,value:selection([first])};h.render(props);h.flush();assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'branch');await h.reply(0,{id:h.branchId,businessId:h.businessId});assert.equal(h.calls[1].args[0],first);
 const next={...props,value:selection([second])};h.render(next);h.flush();await h.reply(1,{id:first,branchId:h.branchId,name:'OLD NAME'});assert.equal(h.calls.length,3);assert.equal(text(h.render(next)).includes('OLD NAME'),false);await h.reply(2,{id:h.branchId,businessId:h.businessId});await h.reply(3,{id:second,branchId:h.branchId,name:'CURRENT NAME'});await h.reply(4,{id:h.branchId,businessId:h.businessId});assert.match(text(h.render(next)),/CURRENT NAME/);h.state.contextRevision++;h.render(next);assert.equal(text(h.render(next)).includes('CURRENT NAME'),false);h.dispose();
});

test('target browser ignores callbacks captured before branch changes and keeps saved selections intact',async()=>{
 const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx'),changed=[],first=h.branchId,second=randomUUID(),id=randomUUID(),props={value:selection([id]),branchId:first,canEdit:()=>true,onChange:value=>changed.push(value)};
 let tree=h.render(props);const old=find(tree,node=>node.props?.kind==='service');tree=h.render({...props,branchId:second});old.props.onToggle('serviceIds',{id:randomUUID(),branchId:first,name:'Stale'});assert.equal(changed.length,0);const summary=find(tree,node=>node.props?.onRemove);assert.deepEqual(JSON.parse(JSON.stringify(summary.props.value.serviceIds)),[id]);find(tree,node=>node.props?.kind==='service').props.onToggle('serviceIds',{id:randomUUID(),branchId:second,name:'Current'});assert.equal(changed.length,1);h.dispose();
});

test('promotion workspace exposes businesswide management in addition to individual branches',async()=>{
 const h=await catalogHarness('src/pages/Salon/SalonPromotions.jsx','PromotionWorkspace');h.state.permissionMode='promotion.manage';const tree=h.render();assert.equal(tree.props.permission,'promotion.manage');assert.equal(typeof tree.props.children,'function');assert.equal(tree.props.children({id:h.branchId}).props.branch.id,h.branchId);
 assert.equal(tree.props.allowAll,true);
 const {h:workspace,props,picker}=await require('./branch-workspace-harness.cjs').workspaceHarness('promotion.manage',{allowAll:tree.props.allowAll});
 const scope=picker();assert.ok(scope);const all=find(scope,node=>node.type==='option'&&node.props.value===''&&text(node).includes('Tất cả'));
 workspace.dispose();h.dispose();assert.ok(all,'Mounted promotion workspace only exposes individual branches; the businesswide management option is absent');
});

test('simple applicability controls and optional editor settings preserve the existing payload fields',async()=>{
 const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx'),changes=[],props={branchId:h.branchId,value:{targetMode:'ALL',serviceIds:[],comboIds:[]},canEdit:()=>true,onChange:next=>changes.push(next)};let tree=h.render(props);assert.match(text(tree),/Tất cả dịch vụ và combo/);assert.match(text(tree),/Chọn dịch vụ và combo cụ thể/);assert.equal(find(tree,node=>node.props?.label==='Đối tượng áp dụng'),null);find(tree,node=>node.props?.type==='radio'&&node.props.value==='SELECTED').props.onChange();assert.deepEqual(JSON.parse(JSON.stringify(changes[0])),selection());
 const editor=await catalogHarness('src/components/promotions/PromotionEditor.jsx');tree=editor.render({canEdit:()=>true,onSave(){},onClose(){}});const details=find(tree,node=>node.type==='details');assert.ok(details);assert.equal(details.props.open,undefined);assert.match(text(details),/Tùy chọn hiển thị/);assert.equal(text(tree).includes('Thời điểm kết thúc không nằm'),false);assert.ok(find(details,node=>node.props?.label==='Trạng thái'));h.dispose();editor.dispose();
});

test('saved target lifecycle stops dependent branch requests after session, scope, permission or unmount changes',async()=>{
 for(const change of ['session','scope','permission','unmount']){
  const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx','PromotionSelectedTargets');h.state.permissionMode='promotion.manage';const id=randomUUID(),branchId=randomUUID(),props={value:selection([id])};h.render(props);h.flush();assert.equal(h.calls.length,1);
  if(change==='session')h.state.user={...h.state.user,sessionId:randomUUID()};else if(change==='scope')h.render({...props,businessId:randomUUID()});else if(change==='permission')h.state.permission=false;else h.dispose();
  await h.reply(0,{id,branchId,name:'Stale name'});assert.equal(h.calls.length,1,change+' must stop before the branch GET');assert.equal(text(h.render(props)).includes('Stale name'),false);h.dispose();
 }
});

test('saved target lifecycle stops later batches when ownership changes during a branch request',async()=>{
 const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx','PromotionSelectedTargets');h.state.permissionMode='promotion.manage';const ids=Array.from({length:7},()=>randomUUID()),branchId=randomUUID(),props={value:selection(ids)};h.render(props);h.flush();assert.equal(h.calls.length,6);for(let i=0;i<6;i++)await h.reply(i,{id:ids[i],branchId,name:'Service '+i});assert.equal(h.calls.length,7);assert.equal(h.calls[6].method,'branch');h.state.generation++;await h.reply(6,{id:branchId,businessId:h.businessId});assert.equal(h.calls.length,7);h.dispose();
});

test('transient target failures show a retryable state instead of deleted labels and retry restores names',async()=>{
 for(const status of [undefined,429,500]){
  const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx','PromotionSelectedTargets');h.state.permissionMode='promotion.manage';const id=randomUUID(),branchId=randomUUID(),props={value:selection([id])};h.render(props);h.flush();h.calls[0].reject(Object.assign(Error('temporary'),{status}));await new Promise(resolve=>setImmediate(resolve));let tree=h.render(props);assert.match(text(tree),/Chưa tải được tên/);assert.equal(text(tree).includes('Không còn khả dụng'),false);button(tree,'Tải lại tên').props.onClick();assert.equal(h.calls.length,2);await h.reply(1,{id,branchId,name:'Đã tải lại'});await h.reply(2,{id:branchId,businessId:h.businessId});tree=h.render(props);assert.match(text(tree),/Đã tải lại/);assert.equal(button(tree,'Tải lại tên'),null);h.dispose();
 }
});

test('403 and 404 target failures remain unavailable without exposing identifiers',async()=>{
 for(const status of [403,404]){
  const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx','PromotionSelectedTargets');h.state.permissionMode='promotion.manage';const id=randomUUID(),props={value:selection([id])};h.render(props);h.flush();h.calls[0].reject(Object.assign(Error(id),{status}));await new Promise(resolve=>setImmediate(resolve));const tree=h.render(props);assert.match(text(tree),/Không còn khả dụng/);assert.equal(text(tree).includes(id),false);assert.equal(button(tree,'Tải lại tên'),null);h.dispose();
 }
});

test('transient branch verification failure remains retryable and never displays an unverified target name',async()=>{
 const h=await catalogHarness('src/components/promotions/PromotionTargets.jsx','PromotionSelectedTargets');h.state.permissionMode='promotion.manage';const id=randomUUID(),branchId=randomUUID(),props={value:selection([id])};h.render(props);h.flush();await h.reply(0,{id,branchId,name:'Unverified name'});h.calls[1].reject(Object.assign(Error('offline'),{status:500}));await new Promise(resolve=>setImmediate(resolve));const tree=h.render(props);assert.equal(text(tree).includes('Unverified name'),false);assert.equal(text(tree).includes('Không còn khả dụng'),false);assert.ok(button(tree,'Tải lại tên'));h.dispose();
});
const promotionRow=(businessId,branchId)=>({id:randomUUID(),businessId,branchId,name:'Ưu đãi tóc',type:'PERCENT',value:'10',startsAt:'2068-03-01T02:00:00Z',endsAt:'2068-03-02T02:00:00Z',active:true,autoApply:true,targets:{targetMode:'ALL',serviceIds:[],comboIds:[],serviceCount:0,comboCount:0}});
const promoPage=items=>({items,total:items.length,page:1,limit:20});

test('businesswide promotion rows and both editors show the actual tenant-verified owning branch name',async()=>{
 const h=await catalogHarness('src/pages/Salon/SalonPromotions.jsx','PromotionList');h.state.permissionMode='promotion.manage';const id=randomUUID(),item=promotionRow(h.businessId,id);h.render();h.flush();await h.reply(0,promoPage([item]));assert.equal(h.calls[1].method,'branch');assert.equal(h.calls[1].args[0],id);assert.equal(text(h.render()).includes('Một chi nhánh'),false);await h.reply(1,{id,businessId:h.businessId,name:'Chi nhánh Quận 3'});let tree=h.render();assert.match(text(tree),/Chi nhánh Quận 3/);assert.match(text(tree),/Tất cả dịch vụ và combo/);assert.equal(text(tree).includes(id),false);button(tree,'Chỉnh sửa').props.onClick();tree=h.render();let editor=find(tree,node=>node.type?.name==='PromotionEditor');assert.equal(editor.props.scopeName,'Chi nhánh Quận 3');assert.deepEqual(JSON.parse(JSON.stringify(editor.props.promotion.targets)),item.targets);editor.props.onClose();tree=h.render();button(tree,'Chỉnh sửa').props.onClick();tree=h.render();editor=find(tree,node=>node.type?.name==='PromotionEditor');assert.equal(editor.props.scopeName,'Chi nhánh Quận 3');h.dispose();
});

test('foreign owning branch fails closed instead of publishing its name in promotion rows or editor scope',async()=>{
 const h=await catalogHarness('src/pages/Salon/SalonPromotions.jsx','PromotionList');h.state.permissionMode='promotion.manage';const id=randomUUID(),item=promotionRow(h.businessId,id);h.render();h.flush();await h.reply(0,promoPage([item]));await h.reply(1,{id,businessId:randomUUID(),name:'FOREIGN BRANCH'});const tree=h.render();assert.equal(text(tree).includes('FOREIGN BRANCH'),false);assert.ok(find(tree,node=>node.props?.message?.includes('Chưa xác minh')));assert.equal(find(tree,node=>node.type==='h2'&&node.props.children===item.name),null);h.dispose();
});

test('promotion branch-name lookups stop after stale list responses and between dependent branch reads',async()=>{
 for(const stage of ['list','branch']){
  const h=await catalogHarness('src/pages/Salon/SalonPromotions.jsx','PromotionList');h.state.permissionMode='promotion.manage';const first=randomUUID(),second=randomUUID(),items=[promotionRow(h.businessId,first),promotionRow(h.businessId,second)];h.render();h.flush();
  if(stage==='list'){h.state.user={...h.state.user,sessionId:randomUUID()};await h.reply(0,promoPage(items));assert.equal(h.calls.length,1);}
  else{await h.reply(0,promoPage(items));assert.equal(h.calls.length,2);h.state.contextRevision++;await h.reply(1,{id:first,businessId:h.businessId,name:'OLD BRANCH'});assert.equal(h.calls.length,2);}
  assert.equal(text(h.render()).includes('OLD BRANCH'),false);h.dispose();
 }
});
