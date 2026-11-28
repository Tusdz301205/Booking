const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{randomUUID}=require('node:crypto'),{load,web,find}=require('./presentation-harness.cjs');
async function setup(){
 const values=[],refs=[],slots=[],effects=[],state={user:{id:randomUUID(),sessionId:randomUUID()},contextRevision:0},props={bookingId:randomUUID(),onChanged:()=>changed++};let cursor=0,ref=0,effect=0,generation=1,poll,changed=0;
 const pending=[],api={get:()=>new Promise(resolve=>pending.push(resolve))};
 const m=await load(path.join(web,'src/components/payments/DepositPanel.jsx'),{state,api:{api},sessionGeneration:{captureSessionGeneration:()=>generation,isSessionGenerationCurrent:v=>v===generation},globals:{setInterval:fn=>(poll=fn,1),clearInterval:()=>{},document:{visibilityState:'visible'}},reactOverrides:{useState:x=>{const i=cursor++;if(!(i in values))values[i]=typeof x==='function'?x():x;return [values[i],v=>values[i]=typeof v==='function'?v(values[i]):v];},useRef:x=>refs[ref++]??(refs[ref-1]={current:x}),useEffect:(fn,deps)=>{const i=effect++,old=slots[i];if(!old||deps.some((v,n)=>!Object.is(v,old.deps[n])))effects.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()};});}}});
 return {props,state,pending,poll:()=>poll(),get changed(){return changed;},switch(){generation++;state.user={id:randomUUID(),sessionId:randomUUID()};},render(){cursor=ref=effect=0;return m.default(props);},async flush(){effects.splice(0).forEach(fn=>fn());await new Promise(r=>setImmediate(r));},dispose(){slots.forEach(s=>s?.cleanup?.());}};
}
const deposit=()=>({fundingSource:'SIMULATED_WALLET',walletScope:'DEMO',status:'HELD',version:0,amountVnd:'30',remainingVnd:'70',storeReceivedAt:null,refunds:[]});
test('Web payment polling updates confirmed money and refreshes parent booking only when the deposit version changes',async t=>{
 const h=await setup();t.after(h.dispose);h.render();await h.flush();const d=deposit();h.pending.shift()({role:'CUSTOMER',deposit:d});await h.flush();assert.ok(find(h.render(),n=>n.type==='dl'));assert.equal(h.changed,0);
 h.poll();h.pending.shift()({role:'CUSTOMER',deposit:{...d,status:'APPLIED',version:1}});await h.flush();assert.ok(find(h.render(),n=>n.type==='dl'));assert.equal(h.changed,1);
});
test('Web payment bank data and a late callback cannot cross an account switch',async t=>{
 const h=await setup();t.after(h.dispose);h.render();await h.flush();const old=h.pending.shift();h.switch();const tree=h.render();assert.equal(tree.props['aria-busy'],'true');await h.flush();old({role:'CUSTOMER',deposit:deposit()});await h.flush();assert.equal(find(h.render(),n=>n.type==='dl'),null);
 h.pending.shift()({role:'CUSTOMER',deposit:{...deposit(),environment:'test',qrUrl:null}});await h.flush();assert.ok(find(h.render(),n=>n.type==='dl'));
});

