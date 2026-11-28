const {test}=require('node:test'),assert=require('node:assert/strict'),{find}=require('./presentation-harness.cjs'),{workspaceHarness}=require('./branch-workspace-harness.cjs');
test('all-branch scope is owner-only, can return from a branch, and captured picker obeys immediate write locks',async()=>{
 const {h,props,branch,picker}=await workspaceHarness('promotion.manage',{allowAll:true});
 let tree=h.render(props);h.flush();assert.ok(find(tree,n=>n.props?.['data-selected-branch']==='all'));assert.ok(find(tree,n=>n.type==='option'&&n.props.value===''));
 picker().props.onChange({target:{value:branch.id}});tree=h.render(props);h.flush();assert.equal(picker().props.value,branch.id);
 const retained=picker(),provider=find(tree,n=>typeof n.props?.value==='function');assert.ok(provider);const token=Symbol('test-lock');provider.props.value(token,true);retained.props.onChange({target:{value:''}});assert.equal(picker().props.value,branch.id);assert.equal(picker().props.disabled,true);
 provider.props.value(token,false);picker().props.onChange({target:{value:''}});tree=h.render(props);h.flush();assert.ok(find(tree,n=>n.props?.['data-selected-branch']==='all'));
 h.state.user.scopes[0].code='RECEPTIONIST';tree=h.render(props);assert.equal(find(tree,n=>n.type==='option'&&n.props.value===''),null);assert.equal(find(tree,n=>n.props?.['data-selected-branch']==='all'),null);h.dispose();
});
test('default branch-required pages do not accidentally acquire businesswide scope',async()=>{
 const {h,props}=await workspaceHarness('catalog.manage');const tree=h.render(props);h.flush();assert.equal(find(tree,n=>n.props?.['data-selected-branch']==='all'),null);assert.equal(find(tree,n=>n.type==='option'&&n.props.value===''),null);h.dispose();
});
