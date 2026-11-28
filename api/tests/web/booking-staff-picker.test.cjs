const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs');
const settle=()=>new Promise(resolve=>setImmediate(resolve)),rows=(items,total=items.length,page=1)=>({items,total,page,limit:20});
const select=tree=>find(tree,n=>n.props?.label==='Chuyên viên').props.children,button=(tree,text)=>find(tree,n=>require('./presentation-harness.cjs').hasLabel(n,text)&&typeof n.props?.onClick==='function');
async function fixture(extra={}) {
  const h=await catalogHarness('src/components/appointments/BookingStaffPicker.jsx');h.state.permissionMode='booking.read';
  const selected=[],props={branchId:h.branchId,onSelect:item=>selected.push(item),...extra};
  h.render(props);h.flush();await h.reply(0,{id:h.branchId,businessId:h.businessId});
  assert.equal(h.calls[1].method,'staff.list');assert.equal(h.calls[1].args[0],h.branchId);assert.equal(h.calls[1].args[1].limit,20);
  return {h,props,selected};
}
test('calendar staff directory uses booking-read authority and includes specialists without bookings, validates selection and clears to All',async()=>{
  const {h,props,selected}=await fixture(),staff={id:randomUUID(),branchId:h.branchId,name:'Chuyên viên chưa có lịch'};
  assert.equal(h.state.can('staff.manage',{businessId:h.businessId}),false);
  await h.reply(1,rows([staff]));const tree=h.render(props),control=select(tree);
  assert.ok(find(tree,n=>n.type==='option'&&n.props.value===staff.id));assert.equal(find(tree,n=>n.type==='details'),null);
  control.props.onChange({target:{value:randomUUID()}});assert.equal(selected.length,0);
  control.props.onChange({target:{value:staff.id}});assert.equal(selected[0].id,staff.id);
  control.props.onChange({target:{value:''}});assert.equal(selected[1],null);
  assert.equal(h.calls.some(call=>call.method==='booking.calendar'),false);
});
test('server paging/search reaches specialists outside page one and keeps selected display names outside results without nesting forms',async()=>{
  const chosen=randomUUID(),{h,props}=await fixture({value:chosen,selectedName:'Người đang lọc'}),first={id:randomUUID(),branchId:h.branchId,name:'Trang đầu'};
  await h.reply(1,rows([first],21));let tree=h.render(props);
  assert.ok(find(tree,n=>n.type==='option'&&n.props.value===chosen&&require('./presentation-harness.cjs').hasLabel(n,'Người đang lọc')));
  button(tree,'Chuyên viên sau').props.onClick();h.render(props);h.flush();await h.reply(2,{id:h.branchId,businessId:h.businessId});assert.equal(h.calls[3].args[1].page,2);
  const second={id:randomUUID(),branchId:h.branchId,name:'Trang hai'};await h.reply(3,rows([second],21,2));tree=h.render(props);
  assert.ok(find(tree,n=>n.type==='option'&&n.props.value===second.id));assert.ok(find(tree,n=>n.type==='option'&&n.props.value===chosen));
  find(tree,n=>n.props?.['aria-label']==='Tên chuyên viên').props.onChange({target:{value:'  Trang hai  '}});tree=h.render(props);let prevented=false;
  find(tree,n=>n.props?.['aria-label']==='Tên chuyên viên').props.onKeyDown({key:'Enter',preventDefault(){prevented=true;}});
  assert.equal(prevented,true);assert.equal(find(tree,n=>n.type==='form'),null);h.render(props);h.flush();await h.reply(4,{id:h.branchId,businessId:h.businessId});assert.equal(h.calls[5].args[1].search,'Trang hai');assert.equal(h.calls[5].args[1].page,1);
  await h.reply(5,rows([]));tree=h.render(props);assert.ok(find(tree,n=>require('./presentation-harness.cjs').hasLabel(n,'Không có chuyên viên phù hợp.')));
  find(tree,n=>n.props?.['aria-label']==='Tên chuyên viên').props.onChange({target:{value:''}});tree=h.render(props);button(tree,'Tìm').props.onClick();h.render(props);h.flush();await h.reply(6,{id:h.branchId,businessId:h.businessId});assert.equal(h.calls[7].args[1].search,undefined);await h.reply(7,rows([first],21));
});
test('failed or foreign directory reads cannot become usable options and retry remains scoped',async()=>{
  const {h,props,selected}=await fixture();h.calls[1].reject(Error('Mất kết nối'));await settle();let tree=h.render(props);
  assert.equal(select(tree).props.disabled,true);const retry=find(tree,n=>n.props?.message==='Mất kết nối');assert.ok(retry);const pending=retry.props.onRetry();await h.reply(2,{id:h.branchId,businessId:h.businessId});
  await h.reply(3,rows([{id:randomUUID(),branchId:randomUUID(),name:'Sai chi nhánh'}]));await pending;tree=h.render(props);
  assert.equal(select(tree).props.disabled,true);assert.ok(find(tree,n=>n.props?.message==='Không tải được danh sách chuyên viên của chi nhánh.'));
  assert.equal(find(tree,n=>n.type==='option'&&require('./presentation-harness.cjs').hasLabel(n,'Sai chi nhánh')),null);select(tree).props.onChange({target:{value:''}});assert.equal(selected.length,0);
});
test('obsolete selection/search/page handlers and late reads are fenced after branch/session changes or disabling',async()=>{
  const {h,props,selected}=await fixture(),old={id:randomUUID(),branchId:h.branchId,name:'Chi nhánh trước'};await h.reply(1,rows([old],21));let tree=h.render(props),oldSelect=select(tree),oldNext=button(tree,'Chuyên viên sau');
  h.render({...props,disabled:true});oldSelect.props.onChange({target:{value:old.id}});assert.equal(selected.length,0);
  h.render(props);h.state.contextRevision++;tree=h.render(props);oldSelect.props.onChange({target:{value:old.id}});oldNext.props.onClick();assert.equal(selected.length,0);assert.equal(find(tree,n=>n.type==='option'&&n.props.value===old.id),null);
  h.flush();await h.reply(2,{id:h.branchId,businessId:h.businessId});
  const other=randomUUID(),next={...props,branchId:other};h.render(next);h.flush();await h.reply(4,{id:other,businessId:h.businessId});assert.equal(h.calls[5].args[0],other);assert.equal(h.calls[5].args[1].page,1);assert.equal(h.calls[5].args[1].search,undefined);
  await h.reply(3,rows([old],21));tree=h.render(next);assert.equal(select(tree).props.disabled,true);assert.equal(find(tree,n=>n.type==='option'&&n.props.value===old.id),null);
  await h.reply(5,rows([]));h.render(next);h.state.generation++;oldSelect.props.onChange({target:{value:old.id}});oldNext.props.onClick();assert.equal(selected.length,0);
});
