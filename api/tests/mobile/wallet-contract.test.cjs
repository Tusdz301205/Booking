const {test}=require('node:test'),{load}=require('./source-harness.cjs');
test('Mobile simulated wallet contract enforces 30%, integer amounts, zero, source and no credentials',()=>require('../wallet-contract-checks.cjs').verify(load('src/utils/walletContract.ts').parseWalletDeposit));
test('Mobile free booking preview requires no wallet reader or bank payment UI',()=>{
 const assert=require('node:assert/strict'),{DepositPreview}=load('src/components/BookingDeposit.tsx',{mocks:{'@react-navigation/native':{useIsFocused:()=>true},'../ui':{AppButton:'AppButton',TextField:'TextField'},'../config/api':{API_BASE_URL:'https://test.invalid'},'./Wallet':{WalletBudget:()=>{throw Error('Free booking must not mount wallet reader');}},'react-native':{View:'View',Text:'Text',StyleSheet:{create:v=>v}}}});
 const node=DepositPreview({deposit:{fundingSource:'SIMULATED_WALLET',totalVnd:'0',depositVnd:'0',remainingVnd:'0'}});assert.equal(node.type,'Text');assert.match(node.props.children,/Không cần cọc hoặc số dư ví/);
});
