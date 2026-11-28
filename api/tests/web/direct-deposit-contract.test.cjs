const {test}=require('node:test'),{pathToFileURL}=require('node:url'),{webPath}=require('../workspace.cjs');
test('Web deposit quote validates exact integer 30%, rejects malformed payment terms and excludes credentials',async()=>{
 const {parseDepositQuote}=await import(pathToFileURL(webPath('src/utils/customerBooking/depositContract.js')).href);
 require('../deposit-contract-checks.cjs').verify(parseDepositQuote);
});
