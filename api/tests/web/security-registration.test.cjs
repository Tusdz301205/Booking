const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{harness,settle,observe}=require('../backend/web-auth-harness.cjs');
test('Web registration publishes only a pending receipt, then verifies without creating an authenticated session',async()=>{
 const h=harness(),receipt={accepted:true,requestId:randomUUID(),expiresIn:600,resendAfter:60},p=h.store.getState().register({email:'test@example.invalid',fullName:'Synthetic Test',password:'Synthetic Password!'});await settle();
 assert.equal(h.calls[0].path,'/auth/register');h.reply(0,202,{...receipt,user:{id:'FORGED'},accessToken:'FORGED'});assert.deepEqual(JSON.parse(JSON.stringify(await p)),receipt);assert.equal(h.store.getState().user,null);assert.equal(h.store.getState().accessToken,null);assert.equal(h.calls.length,1);
 const q=h.api.authApi.verifyRegistration(receipt.requestId,'123456');assert.equal(h.calls[1].path,'/auth/register/verify');h.reply(1,200,{success:true});await q;assert.equal(h.calls.length,2);assert.equal(h.store.getState().user,null);
});
test('malformed registration receipt cannot advance the form or acquire authority',async()=>{
 const h=harness(),p=observe(h.store.getState().register({email:'test@example.invalid',fullName:'Synthetic Test',password:'Synthetic Password!'}));await settle();h.reply(0,202,{accepted:true,requestId:'untrusted',expiresIn:600,resendAfter:60});assert((await p).error);assert.equal(h.store.getState().user,null);
});
