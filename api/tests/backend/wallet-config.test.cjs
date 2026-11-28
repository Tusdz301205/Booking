const {test}=require('node:test'),assert=require('node:assert/strict');
const {environment}=require('./sepay-webhook-fixture.cjs');
const settings=()=>({SEPAY_TEST_WALLET_ENABLED:'true',SEPAY_TEST_WALLET_BANK_CODE:'ACB',SEPAY_TEST_WALLET_ACCOUNT_NUMBER:'0000000001',SEPAY_TEST_WALLET_ACCOUNT_NAME:'TEST RECEIVER',SEPAY_TEST_WALLET_WEBHOOK_SECRET:'T'.repeat(64)});
test('Test wallet requires sandbox credentials and never falls back to live settings',async t=>{
 t.after(environment({SEPAY_WALLET_ENABLED:'true',SEPAY_WALLET_BANK_CODE:'ACB',SEPAY_WALLET_ACCOUNT_NUMBER:'0000000099',SEPAY_WALLET_ACCOUNT_NAME:'OLD LIVE ACCOUNT',SEPAY_WALLET_WEBHOOK_SECRET:'L'.repeat(64),SEPAY_TEST_WALLET_ENABLED:'true'}));
 const p=await import('../../dist/payments/wallet-policy.js');assert.equal(p.testWalletAvailable(),false);
 Object.assign(process.env,settings());assert.equal(p.testWalletConfiguration().environment,'test');assert.equal(p.testWalletConfiguration().accountNumber,'0000000001');assert.equal(p.testWalletAvailable(),true);
 assert.equal(p.walletConfiguration,undefined);assert.equal(p.qrForLiveInvoice,undefined);
});
test('Stale flags cannot enable live payments or bypass demo holds',async t=>{
 t.after(environment({...settings(),GLOWME_PAYMENT_MODE:'LIVE',DIRECT_DEPOSIT_ENABLED:'true',DIRECT_DEPOSIT_LIVE_ENABLED:'true',WALLET_BOOKING_DEPOSIT_ENABLED:'false',SEPAY_WALLET_ENABLED:'true'}));
 const p=await import('../../dist/payments/wallet-policy.js'),{walletMode}=await import('../../dist/payments/wallet-core.js');
 assert.equal(p.activeWalletScope(),'DEMO');assert.equal(p.simulatedPayments(),true);assert.equal(walletMode(),true);assert.equal(p.testWalletConfiguration().environment,'test');
});
test('Pausing new test invoices preserves verification of pending sandbox receipts',async t=>{
 t.after(environment({...settings(),SEPAY_TEST_WALLET_ENABLED:'false'}));const p=await import('../../dist/payments/wallet-policy.js');
 assert.equal(p.testWalletAvailable(),false);assert.throws(()=>p.testWalletConfiguration());assert.equal(p.testWalletConfiguration(true).environment,'test');
});
test('Sandbox credentials and limits fail closed when invalid',async t=>{
 t.after(environment(settings()));const p=await import('../../dist/payments/wallet-policy.js');assert.deepEqual(p.walletLimits(),{minimum:1000n,maximum:500000n});
 for(const [key,value] of Object.entries({SEPAY_TEST_WALLET_MAX_TOPUP_VND:'1',SEPAY_TEST_WALLET_WEBHOOK_SECRET:'short',SEPAY_TEST_WALLET_ACCOUNT_NAME:String.fromCharCode(0),SEPAY_TEST_WALLET_ACCOUNT_NUMBER:''})){
  const original=process.env[key];process.env[key]=value;assert.equal(p.testWalletAvailable(),false,key);if(original===undefined)delete process.env[key];else process.env[key]=original;
 }
});
test('Shared webhook configuration rejects live environment',async t=>{
 t.after(environment({}));const {sepayConfiguration}=await import('../../dist/payments/sepay-webhook.validation.js');
 const c={SEPAY_WEBHOOK_ENABLED:'true',SEPAY_ENVIRONMENT:'live',SEPAY_WEBHOOK_SECRET:'L'.repeat(64),SEPAY_WEBHOOK_BANK_GATEWAY:'ACB',SEPAY_WEBHOOK_ACCOUNT_NUMBER:'0000000099'};
 assert.throws(()=>sepayConfiguration(c));assert.equal(sepayConfiguration({...c,SEPAY_ENVIRONMENT:'test'}).environment,'test');
});
test('Historical live invoices cannot credit balances even with an apparent receipt',async()=>{
 const {completeTopUp}=await import('../../dist/payments/wallet-topup-core.js');const tx={walletTopUp:{findUnique:async()=>({provider:'SEPAY_LIVE',wallet:{scope:'LIVE_LAB'}})}};
 assert.equal(await completeTopUp(tx,'OLD-INVOICE',{provider:'SEPAY_LIVE',code:'WL'+'A'.repeat(24),amount:100000n,identity:'test-only-proof',success:true,bankEventId:'OLD-RECEIPT'}),false);
});
test('Test QR binds the invoice amount/code to the current sandbox receiver and excludes closed/live invoices',async t=>{
 t.after(environment(settings()));const {qrForTestInvoice}=await import('../../dist/payments/wallet-policy.js');
 const invoice={provider:'SEPAY_TEST',status:'PENDING',expiresAt:new Date(Date.now()+60000),code:'GLOW12345678',amountVnd:50000n,receiverSnapshot:{environment:'test',bankCode:'ACB',accountNumber:'0000000001',accountName:'TEST RECEIVER'}};
 const url=new URL(qrForTestInvoice(invoice));assert.equal(url.hostname,'vietqr.app');assert.equal(url.searchParams.get('amount'),'50000');assert.equal(url.searchParams.get('des'),invoice.code);assert.equal(url.searchParams.get('acc'),'0000000001');
 for(const patch of [{provider:'SEPAY_LIVE'},{status:'SUCCESS'},{expiresAt:new Date(0)},{receiverSnapshot:{...invoice.receiverSnapshot,environment:'live'}},{receiverSnapshot:{...invoice.receiverSnapshot,accountNumber:'OTHER-ACCOUNT'}}])assert.equal(qrForTestInvoice({...invoice,...patch}),null);
});
