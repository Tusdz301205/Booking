const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
exports.verify=parse=>{
 const quote={quote:'a'.repeat(64),connectionId:randomUUID(),environment:'live',bankCode:'ACB',accountName:'TEST OWNER',totalVnd:'333333',depositVnd:'100000',remainingVnd:'233333',rateBps:3000,cancellationHours:2};
 assert.equal(parse(undefined),undefined);
 const value=parse({...quote,secret:'MUST NOT LEAK'});assert.ok(Object.isFrozen(value));assert.equal(value.secret,undefined);assert.equal(value.depositVnd,'100000');
 for(const patch of [{depositVnd:'99999'},{remainingVnd:'0'},{totalVnd:'333333.00'},{rateBps:10000},{environment:'unknown'},{quote:'bad'},{connectionId:'bad'},{cancellationHours:-1},{depositVnd:'-1'},{accountName:'Bad\nname'},{totalVnd:'9999999999999'}])assert.throws(()=>parse({...quote,...patch}));
 assert.equal(parse({...quote,totalVnd:'1000000000000',depositVnd:'300000000000',remainingVnd:'700000000000'}).totalVnd,'1000000000000');
};
