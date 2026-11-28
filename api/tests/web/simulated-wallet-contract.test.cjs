const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {load,web}=require('./presentation-harness.cjs'),{mobilePath}=require('../workspace.cjs');
const payload=()=>({internalTest:false,simulation:true,topUpAvailable:true,topUpProvider:'MOCK',topUpLimits:{minimum:'1000',maximum:'500000'},wallet:{scope:'DEMO',availableVnd:'500000',heldVnd:'0'},history:[],total:0,topUps:[{id:'TEST-ID',code:'MO'+'A'.repeat(24),amountVnd:'500000',provider:'MOCK',status:'SUCCESS',expiresAt:'2026-11-25T10:00:00.000Z',qrUrl:null,receipts:[]}]});
test('Web accepts simulated funding without a bank QR and preserves demo identity',async()=>{
 const m=await load(path.join(web,'src/utils/walletReply.js')),input=payload(),r=m.parseWalletReply(input);
 assert.equal(r.wallet.scope,'DEMO');assert.equal(r.topUpProvider,'MOCK');assert.equal(r.topUps[0].qrUrl,null);
 assert.equal(m.parseWalletTopUpReply({internalTest:false,simulation:true,topUp:input.topUps[0]}).topUp.provider,'MOCK');
});
test('Mobile accepts the same demo DTO; bank-funded scope cannot masquerade as a mock top-up',async()=>{
 const m=await load(mobilePath('src/utils/walletReply.ts')),input=payload(),r=m.parseWalletReply(input);
 assert.equal(r.wallet.scope,'DEMO');assert.equal(r.topUpProvider,'MOCK');assert.equal(r.wallet.availableVnd,'500000');
 assert.throws(()=>m.parseWalletReply({...input,wallet:{...input.wallet,scope:'LIVE_LAB'}}));
});
test('SePay Test Mode pending invoices are accepted by both clients without displaying a bank-transfer QR',async()=>{
 const input=payload();input.wallet.availableVnd='0';input.topUpProvider='SEPAY_TEST';input.topUps[0].provider='SEPAY_TEST';input.topUps[0].status='PENDING';input.topUps[0].code='WT'+'A'.repeat(24);
 input.topUps[0].receiverSnapshot={bankCode:'ACB',accountNumber:'0000000001',accountName:'TEST RECEIVER',environment:'test'};
 for(const file of [path.join(web,'src/utils/walletReply.js'),mobilePath('src/utils/walletReply.ts')]){
  const m=await load(file),r=m.parseWalletReply(input);assert.equal(r.topUpProvider,'SEPAY_TEST');assert.equal(r.wallet.availableVnd,'0');assert.equal(r.topUps[0].status,'PENDING');assert.equal(r.topUps[0].qrUrl,null);
 }
});
