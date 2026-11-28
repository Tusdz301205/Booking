const {test}=require('node:test'),assert=require('node:assert/strict');
test('Booking policy minimums reject risky zero values but retain explicitly supported zero settings',async()=>{
 const {DEFAULT_POLICY,POLICY_MINIMUMS,assertPolicyValues}=await import('../../dist/branches/branch-policy.service.js');
 for(const [key,min] of Object.entries(POLICY_MINIMUMS)){
  const valid={...DEFAULT_POLICY,maxPendingBookings:1,[key]:min};assert.doesNotThrow(()=>assertPolicyValues(valid));
  assert.throws(()=>assertPolicyValues({...DEFAULT_POLICY,[key]:min-1}));
  if(min>0)assert.throws(()=>assertPolicyValues({...DEFAULT_POLICY,[key]:0}));
 }
 assert.doesNotThrow(()=>assertPolicyValues({...DEFAULT_POLICY,earlyCheckInMinutes:0,defaultBufferMinutes:0}));
 assert.throws(()=>assertPolicyValues({...DEFAULT_POLICY,maxFutureBookings:2,maxPendingBookings:3}));
 // A partial update is checked against persisted values, not just supplied fields.
 assert.throws(()=>assertPolicyValues({...DEFAULT_POLICY,...{maxFutureBookings:1}}));
 assert.doesNotThrow(()=>assertPolicyValues({...DEFAULT_POLICY,maxFutureBookings:3,maxPendingBookings:3}));
});
