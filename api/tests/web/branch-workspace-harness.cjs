const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs');
exports.workspaceHarness=async(permission='booking.read',extraProps={})=>{
 const h=await catalogHarness('src/components/layout/BranchWorkspace.jsx','default',{reactOverrides:{useSyncExternalStore:(_subscribe,snapshot)=>snapshot()}});
 h.state.permissionMode=permission;h.state.user.scopes=[{code:'BUSINESS_OWNER',businessId:h.businessId,branchId:null}];
 const branch={id:h.branchId,businessId:h.businessId,name:'TEST ONLY workspace'},second={...branch,id:randomUUID(),name:'TEST ONLY second'};
 const props={permission,title:'TEST ONLY',children:item=>({type:'section',props:{'data-selected-branch':item?.id??'all'}}),...extraProps};
 h.render(props);h.flush();assert.equal(h.calls[0].method,'branch.list');await h.reply(0,{items:[branch,second],total:2,page:1,limit:100});
 return{h,props,branch,second,picker:()=>find(h.render(props),n=>n.props?.['aria-label']==='Chọn chi nhánh quản lý')};
};
