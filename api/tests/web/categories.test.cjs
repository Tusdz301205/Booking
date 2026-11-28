const {test}=require('node:test'),assert=require('node:assert/strict'),{catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs'),settle=()=>new Promise(resolve=>setImmediate(resolve));
const walk=(tree,predicate)=>{if(!tree||typeof tree!=='object')return null;if(predicate(tree))return tree;for(const child of [tree.props?.children,tree.props?.footer].flat(Infinity)){const result=walk(child,predicate);if(result)return result;}return null;};
const button=(tree,text)=>walk(tree,n=>require('./presentation-harness.cjs').hasLabel(n,text)&&typeof n.props?.onClick==='function'),field=(tree,label)=>find(tree,n=>n.props?.label===label).props.children,form=tree=>find(tree,n=>n.props?.id==='catalog-category-form'),rows=(items=[],total=items.length,page=1)=>({items,total,page,limit:20}),item={id:'TEST ONLY category',name:'TEST ONLY Hair',slug:'test-hair'};

test('category cover upload blocks save/dismiss until finished, submits bound media and can explicitly remove it',async()=>{
 const h=await catalogHarness(),mediaId=require('node:crypto').randomUUID(),busy=[],props={onBusyChange:value=>busy.push(value)};
 let tree=await h.ready(rows([item]),props);button(tree,'Sửa danh mục').props.onClick();tree=h.render(props);
 const upload=find(tree,n=>n.type?.name==='MediaUpload');assert.equal(upload.props.businessId,h.businessId);assert.equal(upload.props.purpose,'PROMOTIONAL');
 upload.props.onBusyChange(true);await form(tree).props.onSubmit({preventDefault(){}});assert.equal(h.calls.length,1);
 button(tree,'Hủy').props.onClick();assert.ok(h.values[2]);
 upload.props.onUploaded({id:mediaId});upload.props.onBusyChange(false);tree=h.render(props);
 assert.equal(find(tree,n=>n.type?.name==='PrivateMediaPreview').props.mediaId,mediaId);
 const saving=form(tree).props.onSubmit({preventDefault(){}});assert.equal(h.calls[1].args[2].coverMediaId,mediaId);
 await h.reply(1,{...item,coverMediaId:mediaId});await h.reply(2,rows([{...item,coverMediaId:mediaId}]));await saving;
 tree=h.render(props);button(tree,'Sửa danh mục').props.onClick();tree=h.render(props);button(tree,'Gỡ ảnh đại diện').props.onClick();tree=h.render(props);
 const removing=form(tree).props.onSubmit({preventDefault(){}});assert.equal(h.calls[3].args[2].coverMediaId,null);
 await h.reply(3,item);await h.reply(4,rows([item]));await removing;
 assert.throws(()=>upload.props.onUploaded({id:mediaId}),/thay đổi/);
 assert.deepEqual(busy.slice(0,2),[true,false]);
});
test('category form trims current fields, validates slug/name and retains rejected draft with one pending write',async()=>{
 const h=await catalogHarness(),payload=h.module.categoryPayload;assert.deepEqual(JSON.parse(JSON.stringify(payload({name:' Tóc ',slug:' cham-soc-toc ',businessId:'ignored'}))),{name:'Tóc',slug:'cham-soc-toc'});for(const f of [{name:' ',slug:'toc'},{name:'a'.repeat(121),slug:'toc'},{name:'Tóc',slug:'Có Dấu'},{name:'Tóc',slug:'a--b'},{name:'Tóc',slug:'-toc'},{name:'Tóc',slug:'a'.repeat(121)}])assert.throws(()=>payload(f));
 let tree=await h.ready(rows());button(tree,'Thêm danh mục').props.onClick();tree=h.render();field(tree,'Tên danh mục').props.onChange({target:{value:' Tóc '}});field(tree,'Mã danh mục').props.onChange({target:{value:'cham-soc-toc'}});tree=h.render();const saving=form(tree).props.onSubmit({preventDefault(){}});await form(tree).props.onSubmit({preventDefault(){}});assert.equal(h.calls.length,2);assert.equal(h.calls[1].method,'category.create');field(tree,'Tên danh mục').props.onChange({target:{value:'should be locked'}});assert.equal(h.values[2].name,' Tóc ');h.calls[1].reject(Error('TEST ONLY slug duplicate409'));await saving;tree=h.render();assert.equal(field(tree,'Tên danh mục').props.value,' Tóc ');assert.ok(find(tree,n=>require('./presentation-harness.cjs').hasLabel(n,'TEST ONLY slug duplicate409')));assert.equal(h.toasts.length,0);
 const retry=form(tree).props.onSubmit({preventDefault(){}});await h.reply(2,item);h.calls[3].reject(Error('TEST ONLY failed following GET'));await retry;tree=h.render();assert.equal(h.values[2],null);assert.equal(h.toasts.length,1);assert.ok(find(tree,n=>n.props?.message==='TEST ONLY failed following GET'));assert.equal(h.calls.filter(c=>c.method==='category.create').length,2);
});
test('category search and page controls use actual server totals without fetching the whole catalog',async()=>{
 const h=await catalogHarness();let tree=await h.ready(rows([item],41));button(tree,'Trang danh mục sau').props.onClick();tree=h.render();h.flush();assert.equal(h.calls[1].args[1].page,2);await h.reply(1,rows([item],41,2));tree=h.render();assert.equal(button(tree,'Trang danh mục sau').props.disabled,false);field(tree,'Tìm danh mục').props.onChange({target:{value:' Tóc '}});tree=h.render();find(tree,n=>n.type==='form').props.onSubmit({preventDefault(){}});tree=h.render();h.flush();assert.equal(h.calls[2].args[1].page,1);assert.equal(h.calls[2].args[1].search,'Tóc');await h.reply(2,rows());tree=h.render();assert.equal(button(tree,'Trang danh mục sau').props.disabled,true);find(tree,n=>n.type==='form').props.onSubmit({preventDefault(){}});await settle();assert.equal(h.calls[3].method,'category.list');assert.equal(h.calls.length,4);
});
test('category edit/delete uses bound IDs, keeps actual409 and prevents pre-effect old tenant actions or private row rendering',async()=>{
 const h=await catalogHarness();let tree=await h.ready(rows([item]));button(tree,'Sửa danh mục').props.onClick();tree=h.render();field(tree,'Tên danh mục').props.onChange({target:{value:'TEST ONLY renamed'}});tree=h.render();const save=form(tree).props.onSubmit({preventDefault(){}});assert.equal(h.calls[1].method,'category.update');assert.equal(h.calls[1].args[1],item.id);await h.reply(1,{...item,name:'TEST ONLY renamed'});await h.reply(2,rows([item]));await save;tree=h.render();button(tree,'Xóa danh mục').props.onClick();tree=h.render();const old=button(tree,'Xác nhận xóa danh mục'),pending=old.props.onClick();h.calls[3].reject(Error('TEST ONLY category still in use409'));await pending;tree=h.render();assert.ok(find(tree,n=>require('./presentation-harness.cjs').hasLabel(n,'TEST ONLY category still in use409')));assert.equal(h.toasts.length,1);
 const previousCalls=h.calls.length;h.state.contextRevision++;h.state.tenantId='TEST ONLY another Business';tree=h.render({businessId:h.state.tenantId});await old.props.onClick();assert.equal(h.calls.length,previousCalls);assert.equal(find(tree,n=>n.type==='td'&&n.props?.children===item.name),null);assert.equal(find(tree,n=>n.props?.open===true&&n.props?.title==='Xóa danh mục?'),null);
});
test('Category create/update/delete synchronously report pending state to the outer modal until committed reload completes',async()=>{
 for(const action of ['create','update','remove']){
  const h=await catalogHarness(),busy=[],props={onBusyChange:value=>busy.push(value)};let tree=await h.ready(rows([item]),props),pending;
  if(action==='remove'){button(tree,'Xóa danh mục').props.onClick();tree=h.render(props);pending=button(tree,'Xác nhận xóa danh mục').props.onClick();}
  else{button(tree,action==='create'?'Thêm danh mục':'Sửa danh mục').props.onClick();tree=h.render(props);field(tree,'Tên danh mục').props.onChange({target:{value:'TEST ONLY pending'}});field(tree,'Mã danh mục').props.onChange({target:{value:'test-only-pending'}});tree=h.render(props);pending=form(tree).props.onSubmit({preventDefault(){}});}
  assert.deepEqual(busy,[true]);assert.equal(h.calls[1].method,'category.'+action);const inner=find(tree,n=>n.props?.open===true&&typeof n.props?.onClose==='function');inner.props.onClose();assert.ok(h.values[action==='remove'?3:2]);await h.reply(1,item);assert.deepEqual(busy,[true]);await h.reply(2,rows());await pending;assert.deepEqual(busy,[true,false]);assert.equal(h.toasts.length,1);
 }
});
