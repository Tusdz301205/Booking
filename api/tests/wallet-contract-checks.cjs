const assert=require('node:assert/strict');
exports.verify=parse=>{
 const row={fundingSource:'SIMULATED_WALLET',quote:'a'.repeat(64),totalVnd:'101',depositVnd:'31',remainingVnd:'70',rateBps:3000,cancellationHours:2};
 assert.equal(parse(undefined),undefined);
 assert.equal(parse(row).depositVnd,'31');
 assert.equal(parse({...row,totalVnd:'0',depositVnd:'0',remainingVnd:'0'}).depositVnd,'0');
 assert.equal(Object.hasOwn(parse({...row,secret:'TEST ONLY',accountNumber:'TEST ONLY'}),'secret'),false);
 for(const bad of [null,[],{...row,totalVnd:'-1'},{...row,depositVnd:'30',remainingVnd:'71'},{...row,depositVnd:'1.5'},{...row,quote:'broken'},{...row,fundingSource:'DIRECT_SEPAY'},{...row,rateBps:2000},{...row,cancellationHours:-1}])assert.throws(()=>parse(bad));
};
