const {test}=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),vm=require('node:vm'),{build}=require('esbuild');
test('policy form rejects unsupported horizons while retaining valid limits and zero-valued rules',async()=>{
 const built=await build({entryPoints:[path.resolve(__dirname,'../src/components/schedule/BookingPolicyPanel.jsx')],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',packages:'external',loader:{'.css':'empty'},define:{'import.meta.env':'{}'},plugins:[{name:'validation-no-side-effects',setup(b){b.onResolve({filter:/\/useBranchSchedule$/},()=>({path:'test-schedule-hook',external:true}));}}]});
 const module={exports:{}};vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,Date,Number,require:id=>id==='test-schedule-hook'?{}:require(id)});
 const {policyPayload,policyFields}=module.exports,fields=Object.fromEntries(policyFields.map(([name,,minimum])=>[name,String(minimum)]));fields.confirmationMode='MANUAL';fields.bookingHorizonDays='90';
 const result=policyPayload(fields);assert.equal(result.bookingHorizonDays,90);assert.equal(result.leadTimeMinutes,0);assert.equal(result.defaultBufferMinutes,0);
 assert.equal(policyPayload({...fields,bookingHorizonDays:'36500'}).bookingHorizonDays,36500);
 assert.throws(()=>policyPayload({...fields,bookingHorizonDays:'2147483647'}),/vượt phạm vi/);
 for(const value of ['-1','1.5','0','invalid'])assert.throws(()=>policyPayload({...fields,bookingHorizonDays:value}));
});
