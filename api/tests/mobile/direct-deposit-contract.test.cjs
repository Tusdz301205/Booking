const {test}=require('node:test'),{load}=require('./source-harness.cjs');
test('Mobile deposit quote validates exact integer 30%, rejects malformed payment terms and excludes credentials',()=>{
 require('../deposit-contract-checks.cjs').verify(load('src/utils/depositContract.ts').parseDepositQuote);
});
