const {test}=require('node:test'),assert=require('node:assert/strict');
test('Late exception cutoff, held-deposit gate and owner confirmation are explicit',async()=>{
 const {rescheduleTiming,assertHeldRescheduleDeposit,assertLateRescheduleApproval}=await import('../../dist/bookings/late-reschedule.js');const start=new Date('2035-05-01T14:00:00Z');
 assert.equal(rescheduleTiming(start,new Date('2035-05-01T10:00:00Z'),4).lateReschedule,false);assert.equal(rescheduleTiming(start,new Date('2035-05-01T10:00:00.001Z'),4).lateReschedule,true);
 assert.doesNotThrow(()=>assertHeldRescheduleDeposit({fundingSource:'SIMULATED_WALLET',status:'HELD'}));
 for(const status of ['APPLIED','FORFEITED','REFUNDED','PAID'])assert.throws(()=>assertHeldRescheduleDeposit({fundingSource:'SIMULATED_WALLET',status}));assert.throws(()=>assertHeldRescheduleDeposit(null));
 assert.throws(()=>assertLateRescheduleApproval(false,true,'reason'));assert.throws(()=>assertLateRescheduleApproval(true,false,'reason'));assert.throws(()=>assertLateRescheduleApproval(true,true,''));assert.doesNotThrow(()=>assertLateRescheduleApproval(true,true,'reason'));
});
