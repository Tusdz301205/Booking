const {test}=require('node:test'),assert=require('node:assert/strict');

test('Simulated withdrawal recovery runs independently of the new-booking deposit switch',async()=>{
 const {BusinessWithdrawalService}=await import('../../dist/payments/business-withdrawal.service.js');
 const node=process.env.NODE_ENV,mode=process.env.WALLET_BOOKING_DEPOSIT_ENABLED;
 const interval=global.setInterval,clear=global.clearInterval;let tick,recovered=0;
 process.env.NODE_ENV='production';process.env.WALLET_BOOKING_DEPOSIT_ENABLED='false';
 global.setInterval=fn=>{tick=fn;return{unref(){}};};global.clearInterval=()=>{};
 const service=new BusinessWithdrawalService({beforeDisconnect(){}},{});
 service.recover=async()=>{recovered++;};
 try{service.onModuleInit();assert.equal(typeof tick,'function');tick();await new Promise(resolve=>setImmediate(resolve));assert.equal(recovered,1);await service.onModuleDestroy();}
 finally{global.setInterval=interval;global.clearInterval=clear;for(const [key,value] of [['NODE_ENV',node],['WALLET_BOOKING_DEPOSIT_ENABLED',mode]]){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});
