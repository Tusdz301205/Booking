const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs');
const owner=h=>{h.state.permissionMode='branch.manage';h.state.user.scopes=[{code:'BUSINESS_OWNER',businessId:h.businessId,branchId:null}];};
test('Review workspace requires explicit exact Branch and ignores foreign/stale Branch callbacks',async()=>{

 const shell=await catalogHarness('src/pages/Salon/SalonReviews.jsx','ReviewWorkspace');const boundary=shell.render();assert.equal(typeof boundary.props.children,'function');
 const {h,props,branch,picker}=await require('./branch-workspace-harness.cjs').workspaceHarness(boundary.props.permission);const old=picker();old.props.onChange({target:{value:randomUUID()}});assert.equal(picker().props.value,'');old.props.onChange({target:{value:branch.id}});assert.equal(picker().props.value,branch.id);assert.ok(find(h.render(props),n=>n.props?.['data-selected-branch']===branch.id));h.state.contextRevision++;old.props.onChange({target:{value:randomUUID()}});assert.equal(picker().props.value,'');h.dispose();
});
test('Review root forces current Owner role and resets private workspace on session/context changes',async()=>{
 const h=await catalogHarness('src/pages/Salon/SalonReviews.jsx');owner(h);let tree=h.render(),key=tree.key;assert.equal(tree.props.businessId,h.businessId);h.state.contextRevision++;assert.notEqual(h.render().key,key);h.state.user.scopes=[{code:'RECEPTIONIST',businessId:h.businessId,branchId:h.branchId}];assert.equal(find(h.render(),n=>n.props?.businessId),null);
});
