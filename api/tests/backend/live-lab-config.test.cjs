const {test}=require('node:test'),assert=require('node:assert/strict');
test('Private lab configuration preserves unrelated secrets and rejects duplicate keys/newlines',async()=>{
 const {renderEnvironment}=await import('../../tools/sepay/prepare-live-lab.mjs');
 const source='JWT_ACCESS_SECRET=TEST_UNCHANGED\r\nSEPAY_WEBHOOK_SECRET=TEST_OLD_INBOX\r\nGLOWME_WALLET_LIVE_LAB_ENABLED=false\r\n';
 const result=renderEnvironment(source,{GLOWME_WALLET_LIVE_LAB_ENABLED:'false',GLOWME_WALLET_LIVE_LAB_ACCOUNT_NAME:'TEST # OWN HOLDER'});assert.ok(result.includes('JWT_ACCESS_SECRET=TEST_UNCHANGED\r\n'));assert.ok(result.includes('SEPAY_WEBHOOK_SECRET=TEST_OLD_INBOX\r\n'));assert.equal((result.match(/GLOWME_WALLET_LIVE_LAB_ENABLED=/g)||[]).length,1);assert.ok(result.includes('"TEST # OWN HOLDER"'));
 assert.throws(()=>renderEnvironment('TEST_KEY=one\nTEST_KEY=two',{TEST_KEY:'three'}));assert.throws(()=>renderEnvironment('',{TEST_KEY:'bad\nvalue'}));
});
