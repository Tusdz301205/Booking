const {test}=require('node:test'),{pathToFileURL}=require('node:url'),{webPath}=require('../workspace.cjs');
test('Web simulated wallet contract enforces 30%, integer amounts, zero, source and no credentials',async()=>{
 const {parseWalletDeposit}=await import(pathToFileURL(webPath('src/utils/customerBooking/walletContract.js')).href);
 require('../wallet-contract-checks.cjs').verify(parseWalletDeposit);
});
test('Web free booking preview does not mount a balance reader or bank payment UI',async()=>{
 const assert=require('node:assert/strict'),{load,web}=require('./presentation-harness.cjs'),path=require('node:path');
 const {DepositPreview}=await load(path.join(web,'src/components/payments/DepositPanel.jsx'));
 const node=DepositPreview({deposit:{fundingSource:'SIMULATED_WALLET',totalVnd:'0',depositVnd:'0',remainingVnd:'0'}});
 assert.equal(node.type,'p');assert.match(node.props.children,/Không cần cọc hoặc số dư ví/);
});
