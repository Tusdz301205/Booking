const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs'),settle=()=>new Promise(r=>setImmediate(r));

test('fixed service hides package picker; a single configured package is selected without an extra choice',async()=>{
 for(const count of [0,1]){
  const id=randomUUID(),variantId=randomUUID(),changes=[],reports=[];
  const h=await catalogHarness('src/pages/Customer/BookingOptions.jsx','BookingOptions',{publicApi:{variants:async()=>({items:count?[{id:variantId,serviceId:id,name:'Only package',active:true,price:'500000',durationMinutes:60}]:[],total:count,page:1,limit:50}),staff:async()=>({items:[],total:0,page:1,limit:50})}});
  const props={kind:'service',id,branchId:h.branchId,variantId:'',staffId:'',baseOption:{price:'500000',durationMinutes:60},panel:'variants',presentation:'cards',onVariant:value=>{changes.push(value);props.variantId=value;},onReady:value=>reports.push(value)};
  h.render(props);h.flush();await settle();h.render(props);h.flush();const tree=h.render(props);h.flush();
  assert.equal(find(tree,n=>n.type==='button'&&n.props['aria-pressed']!==undefined),null);
  assert.equal(reports.at(-1).ready,true);assert.deepEqual(changes,count?[variantId]:[]);h.dispose();
 }
});

test('multiple packages contain only owner-configured options and require an explicit choice',async()=>{
 const id=randomUUID(),ids=[randomUUID(),randomUUID()],reports=[];
 const h=await catalogHarness('src/pages/Customer/BookingOptions.jsx','BookingOptions',{publicApi:{variants:async()=>({items:ids.map((id,index)=>({id,serviceId:service,name:'Package '+index,active:true})),total:2,page:1,limit:50}),staff:async()=>({items:[],total:0,page:1,limit:50})}}),service=id;
 const props={kind:'service',id,branchId:h.branchId,variantId:'',staffId:'',panel:'variants',presentation:'cards',onVariant:value=>props.variantId=value,onReady:value=>reports.push(value)};
 h.render(props);h.flush();await settle();let tree=h.render(props);h.flush();assert.equal(reports.at(-1).ready,false);
 assert.equal(find(tree,n=>n.type==='button'&&n.props['aria-pressed']===true),null);
 assert.equal(JSON.stringify(tree).includes('Tiêu chuẩn'),false);
 find(tree,n=>n.type==='button'&&n.props['aria-pressed']===false).props.onClick();tree=h.render(props);h.flush();assert.equal(reports.at(-1).ready,true);assert.equal(props.variantId,ids[0]);h.dispose();
});

test('a retired draft choice can be replaced even when only one active package remains',async()=>{
 const id=randomUUID(),active=randomUUID(),reports=[];
 const h=await catalogHarness('src/pages/Customer/BookingOptions.jsx','BookingOptions',{publicApi:{variants:async()=>({items:[{id:active,serviceId:id,name:'Remaining package',active:true}],total:1,page:1,limit:50}),staff:async()=>({items:[],total:0,page:1,limit:50})}});
 const props={kind:'service',id,branchId:h.branchId,variantId:randomUUID(),staffId:'',panel:'variants',presentation:'cards',onVariant:value=>props.variantId=value,onReady:value=>reports.push(value)};
 h.render(props);h.flush();await settle();const tree=h.render(props);h.flush();assert.equal(reports.at(-1).ready,false);
 find(tree,n=>n.type==='button'&&n.props['aria-pressed']===false).props.onClick();h.render(props);h.flush();assert.equal(reports.at(-1).ready,true);assert.equal(props.variantId,active);h.dispose();
});
test('initial public option failure offers an actual retry that restores variants and qualified service staff',async()=>{
 const calls=[],publicApi={variants:()=>new Promise((resolve,reject)=>calls.push({kind:'variant',resolve,reject})),staff:()=>new Promise((resolve,reject)=>calls.push({kind:'staff',resolve,reject}))},h=await catalogHarness('src/pages/Customer/BookingOptions.jsx','BookingOptions',{publicApi}),props={kind:'service',id:randomUUID(),branchId:h.branchId,onVariant(){},onStaff(){}};
 h.render(props);h.flush();calls[0].reject(Error('offline'));calls[1].resolve({items:[],total:0,page:1,limit:50});await settle();let tree=h.render(props);find(tree,n=>(n.type==='button'||n.type?.name==='Button')&&require('./presentation-harness.cjs').hasLabel(n,'Tải lại lựa chọn')).props.onClick();h.render(props);h.flush();assert.equal(calls.length,4);calls[2].resolve({items:[],total:0,page:1,limit:50});calls[3].resolve({items:[{id:randomUUID(),branchId:h.branchId,name:'Test qualified'}],total:1,page:1,limit:50});await settle();tree=h.render(props);assert.ok(find(tree,n=>n.type==='option'&&require('./presentation-harness.cjs').hasLabel(n,'Test qualified')));assert.equal(find(tree,n=>n.props?.role==='alert'),null);h.dispose();
});
test('combo uses per-unit automatic assignment and never offers a branch-wide list as proof of all-member qualification',async()=>{
 let calls=0;const h=await catalogHarness('src/pages/Customer/BookingOptions.jsx','BookingOptions',{publicApi:{variants:async()=>{calls++;},staff:async()=>{calls++;}}}),props={kind:'combo',id:randomUUID(),branchId:h.branchId,onVariant(){},onStaff(){}};h.render(props);h.flush();await settle();const tree=h.render(props);assert.equal(calls,0);assert.equal(find(tree,n=>n.type==='select'),null);assert.ok(JSON.stringify(tree).includes('từng dịch vụ trong combo'));h.dispose();
});
