const {test}=require('node:test'),assert=require('node:assert/strict');
test('GLOW codes match SePay numeric configuration; old WT remains accepted without matching partial codes',async()=>{
 const {newTestPaymentCode,isTestPaymentCode,testPaymentCodes}=await import('../../dist/payments/test-payment-code.js');
 for(let i=0;i<50;i++)assert.match(newTestPaymentCode(),/^GLOW[0-9]{8}$/);
 const legacy='WT'+'A'.repeat(24);assert.equal(isTestPaymentCode(legacy),true);
 assert.deepEqual(testPaymentCodes('GLOW00123456 GLOW00123456 '+legacy),['GLOW00123456',legacy]);
 for(const value of ['GLOW123456','GLOW123456789','GLOW1234ABCD','XGLOW12345678','GLOW12345678X'])assert.deepEqual(testPaymentCodes(value),[]);
});
test('Duplicate codes retry the whole transaction; unrelated uniqueness failures are not retried',async()=>{
 const {retryTestPaymentCode}=await import('../../dist/payments/test-payment-code.js'),{Prisma}=await import('../../dist/generated/prisma/client.js');
 const duplicate=target=>new Prisma.PrismaClientKnownRequestError('TEST collision',{code:'P2002',clientVersion:'test',meta:{target}});
 let calls=0;assert.equal(await retryTestPaymentCode(async()=>{if(++calls===1)throw duplicate(['code']);return 'new-invoice';}),'new-invoice');assert.equal(calls,2);
 calls=0;await assert.rejects(retryTestPaymentCode(async()=>{calls++;throw duplicate(['walletId','keyHash']);}));assert.equal(calls,1);
 calls=0;await assert.rejects(retryTestPaymentCode(async()=>{calls++;throw duplicate(['code']);}));assert.equal(calls,8);
});
