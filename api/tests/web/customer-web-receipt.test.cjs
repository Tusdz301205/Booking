const {test}=require('node:test'),assert=require('node:assert/strict');
test('execution receipt rejects appended runs, nonzero exit, changed logs and stale inputs',async()=>{
 const {sha,verifyReceipt}=await import('../../tools/mvp48/customer-web-check-receipt.mjs'),manifest=[{file:'Product.jsx',sha256:'current'}],testLog='ℹ tests 371\nℹ pass 371\nℹ fail 0\n',buildLog='✓ built in 1.0s\n';
 for(const [kind,log] of [['tests',testLog],['build',buildLog]]){
  const receipt={kind,exitCode:0,signal:null,logSha256:sha(log),manifest};verifyReceipt(receipt,{kind,log,manifest});
  assert.throws(()=>verifyReceipt({...receipt,exitCode:1},{kind,log,manifest}));assert.throws(()=>verifyReceipt({...receipt,signal:'SIGTERM'},{kind,log,manifest}));
  assert.throws(()=>verifyReceipt(receipt,{kind,log:log+'failed later',manifest}));assert.throws(()=>verifyReceipt(receipt,{kind,log,manifest:[{file:'Product.jsx',sha256:'changed'}]}));
  const appended=log+log;assert.throws(()=>verifyReceipt({...receipt,logSha256:sha(appended)},{kind,log:appended,manifest}));
  const failed=log+(kind==='tests'?'ℹ tests 1\nℹ pass 0\nℹ fail 1\n':'error during build\n');assert.throws(()=>verifyReceipt({...receipt,exitCode:1,logSha256:sha(failed)},{kind,log:failed,manifest}));
 }
});
