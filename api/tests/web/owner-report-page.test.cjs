const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs');
const owner=h=>{h.state.permissionMode='reports.owner';h.state.user.scopes=[{code:'BUSINESS_OWNER',businessId:h.businessId,branchId:null}];},field=(tree,label)=>find(tree,n=>n.props?.label===label).props.children;
test('Owner dashboard root requires current Owner/report authority and keys the workspace to user/session/business context',async()=>{
 const h=await catalogHarness('src/pages/Salon/SalonOverview.jsx');owner(h);let tree=h.render(),key=tree.key;assert.equal(tree.props.businessId,h.businessId);h.state.contextRevision++;assert.notEqual(h.render().key,key);h.state.user.scopes[0].code='RECEPTIONIST';assert.equal(find(h.render(),n=>n.props?.businessId),null);h.state.user.scopes[0].code='PLATFORM_ADMIN';assert.equal(find(h.render(),n=>n.props?.businessId),null);
});
test('Dashboard permits tenant-verified branch scope and retains editable date/period filters',async()=>{
 const h=await catalogHarness('src/pages/Salon/SalonOverview.jsx','OwnerReportWorkspace');owner(h);
 let tree=h.render();h.flush();assert.equal(tree.props.className,'max-w-[1500px]');assert.ok(find(tree,n=>n.props?.title==='Thống kê & báo cáo'));
 const request=h.calls.findIndex(call=>call.method==='branch.list');assert.ok(request>=0);
 await h.reply(request,{items:[{id:h.branchId,businessId:h.businessId,name:'TEST ONLY branch'}],total:1,page:1,limit:100});
 tree=h.render();h.flush();let picker=find(tree,n=>n.props?.['aria-label']==='Chọn chi nhánh thống kê');assert.ok(picker);assert.equal(picker.props.disabled,false);
 picker.props.onChange({target:{value:randomUUID()}});assert.equal(h.values[0],'');
 picker.props.onChange({target:{value:h.branchId}});assert.equal(h.values[0],h.branchId);
 tree=h.render();h.flush();picker=find(tree,n=>n.props?.['aria-label']==='Chọn chi nhánh thống kê');picker.props.onChange({target:{value:''}});assert.equal(h.values[0],'');
 const current=h.render();h.flush();picker=find(current,n=>n.props?.['aria-label']==='Chọn chi nhánh thống kê');h.state.contextRevision++;picker.props.onChange({target:{value:h.branchId}});assert.equal(h.values[0],'');h.dispose();picker.props.onChange({target:{value:h.branchId}});assert.equal(h.values[0],'');
 assert.ok(find(current,n=>n.props?.label==='Từ ngày'),'Owner can no longer choose a report start date: only the current month is exposed');
 assert.ok(find(current,n=>n.props?.label==='Đến ngày'),'Owner can no longer choose a report end date');
 assert.ok(find(current,n=>n.props?.label==='Nhóm thời gian'),'Owner can no longer select report grouping');
});

test('Shared paged Branch picker adds optional all-scope selection while preserving existing required-selection defaults and stale guards',async()=>{
 for(const all of [false,true]){const h=await catalogHarness('src/components/catalog/BranchCatalogPicker.jsx');owner(h);let selected='unchanged';const p={permission:'reports.owner',autoSelectSingle:false,allowAll:all,label:all?'Phạm vi chi nhánh':'Chi nhánh',onChange:value=>selected=value};h.render(p);h.flush();await h.reply(0,{items:[{id:h.branchId,businessId:h.businessId,name:'TEST ONLY'}],total:1,page:1,limit:20});let tree=h.render(p),select=field(tree,p.label);select.props.onChange({target:{value:''}});assert.equal(selected,all?null:'unchanged');select.props.onChange({target:{value:h.branchId}});assert.equal(selected.id,h.branchId);h.state.contextRevision++;selected='unchanged';select.props.onChange({target:{value:''}});assert.equal(selected,'unchanged');}
});

test('date and grouping controls send the chosen valid range, reject invalid ranges and ignore stale callbacks',async()=>{
 const h=await catalogHarness('src/pages/Salon/SalonOverview.jsx','OwnerReportWorkspace');owner(h);
 h.render();h.flush();const i=h.calls.findIndex(c=>c.method==='branch.list');
 await h.reply(i,{items:[{id:h.branchId,businessId:h.businessId,name:'TEST ONLY'}],total:1,page:1,limit:100});
 let tree=h.render();h.flush();const oldFrom=field(tree,'Từ ngày');
 field(tree,'Nhóm thời gian').props.onChange({target:{value:'week'}});tree=h.render();h.flush();
 assert.equal(h.calls.filter(c=>c.method==='report.owner').at(-1).args[0].period,'week');
 const chosen=field(tree,'Từ ngày').props.value;oldFrom.props.onChange({target:{value:'1900-01-01'}});assert.equal(field(h.render(),'Từ ngày').props.value,chosen);
 tree=h.render();field(tree,'Đến ngày').props.onChange({target:{value:'2026-09-30'}});tree=h.render();h.flush();
 field(tree,'Từ ngày').props.onChange({target:{value:'2026-09-01'}});tree=h.render();h.flush();
 const sent=h.calls.filter(c=>c.method==='report.owner').at(-1).args[0];assert.equal(sent.from,'2026-09-01T00:00:00+07:00');assert.equal(sent.to,'2026-10-01T00:00:00+07:00');assert.equal(sent.period,'week');assert.equal(sent.businessId,h.businessId);
 const count=h.calls.length;field(tree,'Từ ngày').props.onChange({target:{value:'2027-02-30'}});tree=h.render();h.flush();assert.equal(h.calls.length,count);assert.ok(find(tree,n=>n.props?.message?.includes('Ngày báo cáo')));
 const captured=field(tree,'Nhóm thời gian');h.state.contextRevision++;captured.props.onChange({target:{value:'month'}});assert.equal(field(h.render(),'Nhóm thời gian').props.value,'week');h.dispose();
});
