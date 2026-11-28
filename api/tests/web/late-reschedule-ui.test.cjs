const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {catalogHarness}=require('./catalog-harness.cjs'),{load,web,find}=require('./presentation-harness.cjs'),{mobilePath}=require('../workspace.cjs');
test('Web and mobile preserve explicit late consent only on reschedule commands',async()=>{
 const body={requestType:'RESCHEDULE',expectedBookingVersion:2,proposedStartAt:'2035-05-01T02:00:00Z',reason:'TEST late reason',allowLateReschedule:true};
 for(const file of [path.join(web,'src/utils/customerBooking/bookingChangeContract.js'),mobilePath('src/utils/bookingChangeContract.ts')]){
  const m=await load(file);assert.equal(m.bookingChangeInput(body).allowLateReschedule,true);
  assert.throws(()=>m.bookingChangeInput({...body,allowLateReschedule:'true'}));
  assert.throws(()=>m.bookingChangeInput({requestType:'CANCEL',expectedBookingVersion:2,reason:'TEST',allowLateReschedule:true}));
 }
});
test('Late approval dialog requires both owner checkbox and reason, then sends explicit exception',async()=>{
 const h=await catalogHarness('src/components/appointments/ChangeDecision.jsx'),saved=[],props={action:'APPROVED',lateReschedule:true,expectedVersion:0,expectedBookingVersion:2,busy:false,stale:false,canEdit:()=>true,onConfirm:b=>saved.push(b),onClose(){},onReload(){}};
 const submit=tree=>find(tree,n=>n.type==='form').props.onSubmit({preventDefault(){}});
 let tree=h.render(props);submit(tree);assert.equal(saved.length,0);
 find(tree,n=>n.props?.label==='Ghi chú phản hồi').props.children.props.onChange({target:{value:'TEST owner approves late exception'}});
 tree=h.render(props);submit(tree);assert.equal(saved.length,0);
 find(tree,n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});tree=h.render(props);submit(tree);
 assert.equal(saved.length,1);assert.equal(saved[0].approveLateReschedule,true);assert.equal(saved[0].reviewNote,'TEST owner approves late exception');assert.equal(saved[0].expectedBookingVersion,2);
});
