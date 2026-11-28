const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {load,web,find}=require('./presentation-harness.cjs');
const row={fundingSource:'SIMULATED_WALLET',walletScope:'LIVE_LAB',environment:'test',storeReceivedVnd:'315000',depositActivityVnd:'135000',refundedVnd:'0',completedServiceVnd:'450000',heldDepositVnd:'0',unconfirmedStoreVnd:'315000',unconfirmedStoreCount:1};
test('Money cards keep store receipts distinct from deposits and service value; selecting a source never sums scopes',async()=>{
 const m=await load(path.join(web,'src/components/reports/OwnerFinanceSummary.jsx'),{reactOverrides:{useState:()=>[null,()=>{}]}});
 const tree=m.default({report:{finance:[row,{...row,walletScope:'DEMO',storeReceivedVnd:'999000'}],financeCoverage:{untrackedCompletedCount:0}}});
 const cards=find(tree,n=>n.props?.className==='finance-primary').props.children;
 assert.deepEqual(Array.from(cards,card=>card.props.children[1].props.children),['315.000 đ','135.000 đ','0 đ']);
 assert.equal(find(tree,n=>n.props?.['aria-label']==='Nguồn thanh toán').props.children.length,2);
 const pending=find(tree,n=>n.props?.className==='finance-pending');
 assert.equal(find(pending,n=>n.type==='strong').props.children,'315.000 đ');
 assert.equal(JSON.stringify(tree).includes('Ví mô phỏng'),false);
});
test('Chart displays only the selected payment source and zero/absent series stays empty',async()=>{
 const m=await load(path.join(web,'src/components/reports/OwnerFinanceSummary.jsx'),{testExports:['Trend']});
 const report={filters:{period:'day'},financeTrend:[{...row,bucket:'2026-11-10'},{...row,walletScope:'DEMO',bucket:'2026-11-11',storeReceivedVnd:'999000'}]};
 const chart=find(m.Trend({report,row}),n=>Array.isArray(n.props?.data));
 assert.equal(chart.props.data.length,1);assert.equal(chart.props.data[0].storeReceivedVnd,315000);
 assert.equal(find(m.Trend({report:{...report,financeTrend:[]},row}),n=>Array.isArray(n.props?.data)),null);
});
