const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');

// Load only the service, never the app, .env or a database connection.
const filename=path.resolve(__dirname,'../../src/branches/branch-policy.service.ts');
const output=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023,experimentalDecorators:true}}).outputText;
const mod={exports:{}};
vm.runInNewContext(output,{module:mod,exports:mod.exports,require:name=>name.includes('prisma.service')?{}:name.includes('mutation-authority')?require('./source-authority.cjs'):require(name),Date,Number});
const {assertBookingHorizon,BranchPolicyService,DEFAULT_POLICY}=mod.exports;

test('booking horizons reject arithmetic overflow without choosing a new business limit',()=>{
 const now=new Date('2026-10-27T00:00:00.000Z');
 for(const days of [1,90,365,36500,1000000])assert.doesNotThrow(()=>assertBookingHorizon(days,now));
 for(const days of [0,-1,1.5,NaN,Infinity,2147483647,100000000])assert.throws(()=>assertBookingHorizon(days,now),error=>error.getStatus()===400);
});

test('policy updates validate the merged horizon before upsert or audit, including legacy invalid config',async()=>{
 let saved=0,audited=0,policy={...DEFAULT_POLICY};
 const tx={$queryRaw:async()=>[],$executeRaw:async()=>0,userSession:{findFirst:async()=>({id:'session'})},branch:{findFirst:async()=>({businessId:'business'})},userRole:{findFirst:async()=>({id:'grant'})},branchBookingPolicy:{findUnique:async()=>policy,upsert:async({update})=>{saved++;policy={...policy,...update};return policy;}},auditLog:{create:async()=>{audited++;}}};
 const service=new BranchPolicyService({client:{$transaction:async work=>work(tx)}}),actor={userId:'owner'};
 await assert.rejects(service.update(actor,'branch',{bookingHorizonDays:2147483647}),error=>error.getStatus()===400);
 assert.equal(saved,0);assert.equal(audited,0);assert.equal(policy.bookingHorizonDays,90);
 await service.update(actor,'branch',{bookingHorizonDays:36500});assert.equal(saved,1);assert.equal(audited,1);assert.equal(policy.bookingHorizonDays,36500);
 policy={...policy,bookingHorizonDays:2147483647};
 await assert.rejects(service.update(actor,'branch',{confirmationMode:'AUTO'}),error=>error.getStatus()===400);assert.equal(saved,1);
 await service.update(actor,'branch',{bookingHorizonDays:90});assert.equal(saved,2);assert.equal(audited,2);assert.equal(policy.bookingHorizonDays,90);
});
