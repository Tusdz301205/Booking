const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{load}=require('./presentation-harness.cjs'),{webPath}=require('../workspace.cjs');
const fixture=()=>{const branchId=randomUUID();return{id:randomUUID(),status:'OFFERED',date:'2026-11-09T00:00:00.000Z',fromMinute:540,toMinute:600,label:'TEST ONLY service',branchId,branch:{id:branchId,businessId:randomUUID(),name:'TEST ONLY branch',address:'TEST ONLY address'},offers:[{id:randomUUID(),status:'PENDING',startAt:'2026-11-09T02:00:00.000Z',endAt:'2026-11-09T02:30:00.000Z',expiresAt:'2026-11-09T01:50:00.000Z',bookingId:null}]};};
test('Waitlist cards reject wrong branch bindings, malformed windows and contradictory accepted booking receipts',async()=>{
 const {waitlistEntry,waitlistPrice}=await load(webPath('src/utils/waitlist.js')),entry=fixture();assert.equal(waitlistEntry(entry),entry);
 for(const patch of [{branchId:randomUUID()},{fromMinute:700},{toMinute:1441},{date:'not-a-date'},{offers:[{...entry.offers[0],status:'ACCEPTED'}]},{offers:[{...entry.offers[0],bookingId:randomUUID()}]},{offers:[{...entry.offers[0],expiresAt:'2026-11-09T03:00:00.000Z'}]}])assert.throws(()=>waitlistEntry({...entry,...patch}));
 assert.equal(waitlistPrice({bookingQuote:'b'.repeat(64),totalEstimatedAmount:'100000.00',walletDeposit:{depositVnd:'30000',remainingVnd:'70000',quote:'a'.repeat(64)}}).walletDeposit.depositVnd,'30000');
 for(const patch of [{totalEstimatedAmount:'NaN'},{totalEstimatedAmount:'-10.00'},{walletDeposit:{depositVnd:'-1',remainingVnd:'1',quote:'x'}}])assert.throws(()=>waitlistPrice({bookingQuote:'b'.repeat(64),totalEstimatedAmount:'100000.00',...patch}));
});
test('Waitlist notification verifies the owned entry and current customer session before navigation',async()=>{
 const id=randomUUID(),state={user:{id:randomUUID(),sessionId:randomUUID(),workspace:'CUSTOMER'},contextRevision:0,activeContext:()=>({tenantId:null}),can:()=>true},calls=[];
 let resolve,lease=1;const m=await load(webPath('src/utils/notificationTarget.js'),{state,api:{request:path=>{calls.push(path);return new Promise(r=>resolve=r);}},sessionGeneration:{captureSessionGeneration:()=>lease,isSessionGenerationCurrent:v=>v===lease}});
 const note={target:{kind:'WAITLIST',id}},first=m.resolveNotificationTarget(note);assert.deepEqual(calls,['/waitlist/'+id]);resolve({id});assert.equal((await first).href,'/customer/waitlist?entryId='+id);
 const wrong=m.resolveNotificationTarget(note);resolve({id:randomUUID()});await assert.rejects(wrong);
 const stale=m.resolveNotificationTarget(note);lease++;resolve({id});await assert.rejects(stale);
 state.user.workspace='SALON';await assert.rejects(m.resolveNotificationTarget(note));assert.equal(calls.length,3);
});
