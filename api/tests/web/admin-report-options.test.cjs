const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs');
async function setup(){
 const h=await catalogHarness('src/components/reports/AdminReportScopePicker.jsx');
 h.state.user={...h.state.user,workspace:'PLATFORM',sessionType:'admin',scopes:[{code:'PLATFORM_ADMIN',businessId:null,branchId:null}]};
 h.state.tenantId=null;h.state.can=code=>h.state.permission&&code==='reports.admin';return h;
}
const data=(kind,items,extra={})=>({kind,items,total:items.length,page:1,limit:20,selected:null,...extra});
test('Admin picker resolves a selected customer outside search results and never uses a User ID or a fabricated selection',async()=>{
 const h=await setup(),id=randomUUID(),other=randomUUID(),changes=[],props={kind:'customers',label:'Khách hàng',value:id,onChange:id=>changes.push(id)};
 h.render(props);h.flush();assert.equal(h.calls[0].method,'adminReport.options');assert.equal(h.calls[0].args[1].selectedId,id);
 await h.reply(0,data('customers',[{id:other,name:'Minh Anh'}],{selected:{id,name:'Mai Anh'}}));
 let tree=h.render(props),select=find(tree,n=>n.props?.value===id&&n.props?.onChange);
 assert.ok(find(tree,n=>n.type==='option'&&[n.props.children].flat().join('')==='Mai Anh'));
 select.props.onChange({target:{value:randomUUID()}});assert.equal(changes.length,0);
 select.props.onChange({target:{value:other}});assert.deepEqual(changes,[other]);
 h.state.generation++;select.props.onChange({target:{value:''}});assert.equal(changes.length,1);
});
test('Admin picker searches server-side, resets pages and rejects old scope callbacks and mismatched selected responses',async()=>{
 const h=await setup(),id=randomUUID(),props={kind:'branches',label:'Chi nhánh',businessId:id,onChange:()=>assert.fail('stale selection')};
 h.render(props);h.flush();await h.reply(0,data('branches',[{id:randomUUID(),name:'Quận 3'}],{total:21}));
 let tree=h.render(props);find(tree,n=>require('./presentation-harness.cjs').hasLabel(n,'Tìm kiếm nâng cao')).props.onClick();tree=h.render(props);find(tree,n=>require('./presentation-harness.cjs').hasLabel(n,'Sau')).props.onClick();tree=h.render(props);h.flush();assert.equal(h.calls[1].args[1].page,2);
 await h.reply(1,data('branches',[],{page:2,total:21}));tree=h.render(props);
 find(tree,n=>n.props?.['aria-label']==='Tìm thêm chi nhánh').props.onChange({target:{value:'Thủ Đức'}});
 tree=h.render(props);find(tree,n=>n.type==='form').props.onSubmit({preventDefault(){}});h.render(props);h.flush();assert.equal(h.calls[2].args[1].page,1);assert.equal(h.calls[2].args[1].search,'Thủ Đức');
 const old=find(tree,n=>n.props?.value===''&&n.props?.onChange),next={...props,businessId:randomUUID(),value:randomUUID()};
 h.render(next);h.flush();old.props.onChange({target:{value:''}});
 await h.reply(3,data('branches',[],{selected:{id:randomUUID(),name:'Wrong branch'}}));
 assert.ok(find(h.render(next),n=>n.props?.role==='alert'));
});
