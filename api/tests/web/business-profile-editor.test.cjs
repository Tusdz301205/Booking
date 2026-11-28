const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {load,web,find}=require('./presentation-harness.cjs'),{catalogHarness}=require('./catalog-harness.cjs');
const settle=()=>new Promise(resolve=>setImmediate(resolve)),plain=value=>JSON.parse(JSON.stringify(value));
const button=(tree,label)=>find(tree,n=>require('./presentation-harness.cjs').hasLabel(n,label)&&typeof n.props?.onClick==='function');
const editor=tree=>find(tree,n=>n.type?.name==='BusinessProfileEditor');
const data={name:'  Nắng Móng Studio  ',serviceFocus:'  Nail  ',description:'  Chăm sóc móng  ',contactEmail:' hello@example.com ',contactPhone:' 0901234567 '};
async function profile(){
 const h=await catalogHarness('src/pages/Salon/SalonProfile.jsx','default',{routerOverrides:{useNavigate:()=>()=>{}}});
 h.state.permissions=new Set(['branch.manage','business.manage']);h.state.can=code=>h.state.permissions.has(code);
 h.business={...data,id:h.businessId,status:'APPROVED',name:data.name.trim()};
 h.render();h.flush();await h.reply(0,h.business);await h.reply(1,{items:[],page:1,limit:20,total:0});
 h.open=()=>{button(h.render(),'Sửa thông tin').props.onClick();return editor(h.render());};return h;
}
test('business metadata body trims and whitelists editable fields without approval, identity or document data',async()=>{
 const {businessProfileBody:body}=await load(path.join(web,'src/components/catalog/BusinessProfileEditor.jsx'));
 assert.deepEqual(plain(body({...data,id:'foreign',status:'DRAFT',legalDocuments:['fake']})),{name:'Nắng Móng Studio',serviceFocus:'Nail',description:'Chăm sóc móng',contactEmail:'hello@example.com',contactPhone:'0901234567'});
 assert.deepEqual(plain(body({...data,serviceFocus:' ',description:' ',contactEmail:' ',contactPhone:' '})),{name:'Nắng Móng Studio',serviceFocus:null,description:'',contactEmail:null,contactPhone:null});
 for(const invalid of [{name:'x'},{name:'x'.repeat(121)},{serviceFocus:'x'.repeat(121)},{description:'x'.repeat(5001)},{contactEmail:'wrong'},{contactPhone:'call me'}])assert.throws(()=>body({...data,...invalid}));
});
test('editor preserves input on server failure, rejects invalid values and honors immediate busy/permission guards',async()=>{
 const values=[],saves=[];let cursor=0,available=true,closed=0;
 const {default:Editor}=await load(path.join(web,'src/components/catalog/BusinessProfileEditor.jsx'),{reactOverrides:{useState:initial=>{const i=cursor++;if(!(i in values))values[i]=typeof initial==='function'?initial():initial;return[values[i],next=>values[i]=typeof next==='function'?next(values[i]):next];}}});
 const props={business:data,busy:false,canEdit:()=>available,onSave:body=>saves.push(body),onClose:()=>{closed++;}};
 const render=(extra={})=>{cursor=0;return Editor({...props,...extra});},submit=tree=>tree.props.onSubmit({preventDefault(){}});
 let tree=render(),input=find(tree,n=>n.props?.label==='Tên thương hiệu').props.children;
 input.props.onChange({target:{value:'x'}});submit(render());assert.equal(saves.length,0);assert.ok(find(render(),n=>n.props?.role==='alert'));
 input.props.onChange({target:{value:'  Nắng Móng mới  '}});submit(render());assert.equal(saves.length,1);assert.equal(saves[0].name,'Nắng Móng mới');
 tree=render({error:'Đường dẫn đã được sử dụng'});assert.equal(find(tree,n=>n.props?.label==='Tên thương hiệu').props.children.props.value,'  Nắng Móng mới  ');assert.equal(find(tree,n=>n.props?.role==='alert').props.children,'Đường dẫn đã được sử dụng');
 available=false;submit(tree);input.props.onChange({target:{value:'Must not change'}});assert.equal(saves.length,1);assert.equal(values[0].name,'  Nắng Móng mới  ');
 button(render(),'Đóng').props.onClick();assert.equal(closed,1);button(render({busy:true}),'Đóng').props.onClick();assert.equal(closed,1);
 available=true;submit(render({busy:true}));assert.equal(saves.length,1);
});
test('approved profile exposes editor, saves exact tenant once and reloads without changing approval or branch page',async()=>{
 const h=await profile();h.values[0].page=2;const e=h.open();assert.equal(e.props.business.status,'APPROVED');
 const body={name:'Nắng Móng mới',description:'Đã cập nhật',contactEmail:null,contactPhone:null};const pending=e.props.onSave(body);await e.props.onSave(body);e.props.onClose();
 assert.equal(h.calls.length,3);assert.equal(h.calls[2].method,'business.update');assert.deepEqual(h.calls[2].args,[h.businessId,body]);assert.ok(editor(h.render()));assert.equal(editor(h.render()).props.busy,true);
 const tree=h.render(),media=find(tree,n=>n.type?.name==='ResourceMediaSection'),legal=find(tree,n=>n.type?.name==='LegalDocumentsPanel');assert.ok(media);assert.equal(media.props.disabled,true);assert.equal(media.props.canOpen(),false);assert.equal(legal.props.canStart(),false);
 await h.reply(2,{...h.business,...body});assert.equal(editor(h.render()),null);assert.equal(h.toasts[0][0],'success');assert.equal(h.calls[4].args[1],2);
 await h.reply(3,{...h.business,...body});await h.reply(4,{items:[],total:0,page:2,limit:20});await pending;assert.equal(h.values[0].business.status,'APPROVED');assert.equal(h.values[0].page,2);h.dispose();
});
test('conflict keeps editor open with error and allows retry; wrong-tenant response is never installed',async()=>{
 const h=await profile();let e=h.open(),pending=e.props.onSave({name:'Nắng mới'});h.calls[2].reject(Object.assign(Error('Đường dẫn đã được sử dụng'),{status:409}));await pending;
 e=editor(h.render());assert.equal(e.props.error,'Đường dẫn đã được sử dụng');assert.equal(e.props.busy,false);assert.equal(h.toasts.length,0);
 pending=e.props.onSave({name:'Nắng mới'});await h.reply(3,{id:randomUUID(),name:'Foreign'});await pending;assert.equal(h.values[0].business.id,h.businessId);assert.match(editor(h.render()).props.error,/Chưa xác minh/);assert.equal(h.toasts.length,0);h.dispose();
});
test('closed edit lease cannot save or close a reopened editor',async()=>{
 const h=await profile(),old=h.open();old.props.onClose();await old.props.onSave({name:'Old'});assert.equal(h.calls.length,2);const next=h.open();old.props.onClose();await old.props.onSave({name:'Old'});assert.ok(editor(h.render()));assert.equal(h.calls.length,2);next.props.onClose();assert.equal(editor(h.render()),null);h.dispose();
});
test('media and legal locks block captured save callbacks before rerender',async()=>{
 for(const kind of ['ResourceMediaSection','LegalDocumentsPanel']){const h=await profile(),e=h.open(),panel=find(h.render(),n=>n.type?.name===kind);assert.ok(panel);panel.props.onBusyChange(true);await e.props.onSave({name:'Blocked'});assert.equal(h.calls.length,2);panel.props.onBusyChange(false);e.props.onClose();assert.equal(editor(h.render()),null);h.dispose();}
});
test('retained save callbacks are inert after tenant, identity, generation, revision or either permission changes',async()=>{
 for(const change of ['tenant','identity','generation','revision','branch.manage','business.manage']){
  const h=await profile(),e=h.open();
  if(change==='tenant')h.state.tenantId=randomUUID();else if(change==='identity')h.state.user={id:randomUUID(),sessionId:randomUUID()};else if(change==='generation')h.state.generation++;else if(change==='revision')h.state.contextRevision++;else h.state.permissions.delete(change);
  await e.props.onSave({name:'Blocked'});assert.equal(h.calls.length,2,change);h.dispose();
 }
});
test('late response after scope or business permission loss cannot install data or announce success',async()=>{
 for(const change of ['tenant','business.manage','unmount']){const h=await profile(),e=h.open(),pending=e.props.onSave({name:'Late'});
  if(change==='tenant')h.state.tenantId=randomUUID();else if(change==='business.manage')h.state.permissions.delete(change);else h.dispose();
  await h.reply(2,{...h.business,name:'Late'});await pending;assert.equal(h.calls.length,3);assert.equal(h.toasts.length,0);assert.equal(h.values[0].business.name,h.business.name);h.dispose();
 }
});
test('branch-only manager cannot discover business editor',async()=>{
 const h=await profile();h.state.permissions.delete('business.manage');assert.equal(button(h.render(),'Sửa thông tin doanh nghiệp'),null);assert.equal(editor(h.render()),null);h.dispose();
});
test('expired editor lease can dismiss; credential rotation during save releases loading without applying stale data',async()=>{
 const h=await profile(),old=h.open();h.state.generation++;old.props.onClose();assert.equal(editor(h.render()),null);
 const next=h.open(),pending=next.props.onSave({name:'Late'});h.state.generation++;await h.reply(2,{...h.business,name:'Late'});await pending;
 const e=editor(h.render());assert.equal(e.props.busy,false);assert.equal(e.props.canEdit(),false);assert.equal(h.toasts.length,0);assert.equal(h.values[0].business.name,h.business.name);e.props.onClose();assert.equal(editor(h.render()),null);h.dispose();
});
