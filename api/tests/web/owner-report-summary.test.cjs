const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{load,web,find}=require('./presentation-harness.cjs');
const fixture=()=>({filters:{businessId:'TEST ONLY',branchId:null,from:'2026-10-16T17:00:00.000Z',to:'2026-10-19T17:00:00.000Z',period:'day'},totals:{bookingCount:3,itemCount:5,noShowRateDenominator:3,noShowRatePercent:'33.33'},byStatus:{PENDING:0,CONFIRMED:0,CHECKED_IN:0,COMPLETED:2,CANCELLED:0,REJECTED:0,NO_SHOW:1,EXPIRED:0},ratings:{bookingReviewCount:2,overallRatingAverage:'4.00',unitRatingCount:3,averageUnitRating:'3.00'},trend:[{bucket:'2026-10-17',bookingCount:2,completedCount:2,noShowCount:0},{bucket:'2026-10-19',bookingCount:1,completedCount:0,noShowCount:1}]}),plain=x=>JSON.parse(JSON.stringify(x));
test('Owner trend fills missing HCMC day/week/month buckets with zero and preserves partial first calendar bucket counts',async()=>{
 const m=await load(path.join(web,'src/components/reports/OwnerReportSummary.jsx')),r=fixture();assert.deepEqual(plain(m.reportTrend(r)),[r.trend[0],{bucket:'2026-10-18',bookingCount:0,completedCount:0,noShowCount:0},r.trend[1]]);
 const week={...r,filters:{...r.filters,period:'week'},trend:[{bucket:'2026-10-12',bookingCount:2,completedCount:2,noShowCount:0},{bucket:'2026-10-19',bookingCount:1,completedCount:0,noShowCount:1}]};assert.deepEqual(plain(m.reportTrend(week)),week.trend);
 const month={...r,filters:{...r.filters,from:'2024-02-28T17:00:00Z',to:'2024-04-01T17:00:00Z',period:'month'},trend:[{bucket:'2024-02-01',bookingCount:1,completedCount:1,noShowCount:0}]};assert.deepEqual(plain(m.reportTrend(month)).map(x=>[x.bucket,x.bookingCount]),[['2024-02-01',1],['2024-03-01',0],['2024-04-01',0]]);
 for(const change of [{period:'year'},{to:r.filters.from},{from:'invalid'},{to:'2030-01-01T00:00:00Z'}])assert.throws(()=>m.reportTrend({...r,filters:{...r.filters,...change}}));
});
test('Finance takes the first position; booking activity is compact with expandable status details',async()=>{
 const m=await load(path.join(web,'src/components/reports/OwnerReportSummary.jsx')),tree=m.default({report:fixture()});
 assert.equal(tree.props.children[0].props.report.totals.bookingCount,3);
 const activity=find(tree,n=>n.props?.['aria-label']==='Hoạt động trong kỳ');
 assert.ok(activity);const cells=find(activity,n=>n.type==='dl').props.children;
 assert.equal(cells.length,4);
 assert.deepEqual(Array.from(cells,cell=>cell.props.children[1].props.children),['3','2','0','4/5']);
 assert.equal(find(activity,n=>n.props?.className==='finance-status-list').props.children.length,8);
 assert.equal(find(tree,n=>n.props?.dataKey==='bookingCount'),null);
});
test('Zero activity keeps zeros and an absent rating without charting invented activity',async()=>{
 const m=await load(path.join(web,'src/components/reports/OwnerReportSummary.jsx')),r=fixture();r.totals.bookingCount=0;r.byStatus.COMPLETED=0;r.ratings.overallRatingAverage=null;
 const cells=find(m.default({report:r}),n=>n.type==='dl').props.children;
 assert.deepEqual(Array.from(cells,cell=>cell.props.children[1].props.children),['0','0','0','Chưa có']);
});