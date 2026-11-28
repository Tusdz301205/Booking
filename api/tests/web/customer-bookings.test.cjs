const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{catalogHarness}=require('./catalog-harness.cjs'),{find}=require('./presentation-harness.cjs');
const settle=()=>new Promise(r=>setImmediate(r));

test('overdue tab requests the server classification and past appointments do not offer a reschedule shortcut',async()=>{
 let query=new URLSearchParams({tab:'overdue'});const reads=[],routes=[];
 const row={id:randomUUID(),status:'CONFIRMED',version:1,startAt:'2026-11-07T07:00:00Z',endAt:'2026-11-07T09:00:00Z',branch:{name:'Test salon',address:'Test address'},items:[],totalEstimatedAmount:'790000.00'};
 const h=await catalogHarness('src/pages/Customer/CustomerBookings.jsx','default',{customerApi:{mine:async q=>{reads.push(q);return{items:[row],total:1,page:1,limit:10,serverNow:'2026-11-25T00:00:00Z'};}},routerOverrides:{useSearchParams:()=>[query,q=>{routes.push(q);query=new URLSearchParams(q);}]}});
 h.render();h.flush();await settle();const tree=h.render();assert.equal(reads[0].tab,'overdue');
 assert.ok(JSON.stringify(tree).includes('Cơ sở chưa cập nhật kết quả'));
 assert.equal(find(tree,n=>(n.type?.name==='Button'||n.type?.displayName==='Button')&&require('./presentation-harness.cjs').hasLabel(n,'Đổi lịch')),null);
 assert.ok(find(tree,n=>(n.type?.name==='Button'||n.type?.displayName==='Button')&&JSON.stringify(n.props.children).includes('Xem chi tiết')));
 find(tree,n=>n.type==='button'&&require('./presentation-harness.cjs').hasLabel(n,'Sắp tới')).props.onClick();assert.equal(routes.at(-1).tab,'upcoming');h.dispose();
});
test('own history only requests mine and immediately hides previous tab/session data before a new read settles',async()=>{
 const requests=[],customerApi={mine:query=>new Promise(resolve=>requests.push({query,resolve}))},routes=[];let query=new URLSearchParams();
 const h=await catalogHarness('src/pages/Customer/CustomerBookings.jsx','default',{customerApi,routerOverrides:{useSearchParams:()=>[query,x=>{routes.push(x);query=new URLSearchParams(x);}],useNavigate:()=>()=>{}}});h.state.user.sessionType='customer';h.render();h.flush();assert.deepEqual(JSON.parse(JSON.stringify(requests[0].query)),{tab:'upcoming',page:1});
 requests[0].resolve({items:[],total:0,page:1,limit:10});await settle();let tree=h.render();const full=JSON.stringify(tree,(k,v)=>typeof v==='function'?undefined:v);assert.ok(full.includes('Chưa có lịch hẹn'));find(tree,n=>(n.type==='button'||(n.type?.name==='Button'||n.type?.displayName==='Button'))&&require('./presentation-harness.cjs').hasLabel(n,'Tất cả')).props.onClick();tree=h.render();assert.equal(JSON.stringify(tree).includes('Chưa có lịch hẹn'),false);h.flush();assert.equal(requests[1].query.tab,'all');h.state.user.sessionId=randomUUID();tree=h.render();requests[1].resolve({items:[],total:0,page:1,limit:10});await settle();assert.equal(JSON.stringify(h.render()).includes('Chưa có lịch hẹn'),false);h.dispose();
});

test('opening a detail uses its own screen and cannot render under a stale list filter',async()=>{
 const id=randomUUID(),reads=[],query=new URLSearchParams({bookingId:id,tab:'completed'}),h=await catalogHarness('src/pages/Customer/CustomerBookings.jsx','default',{customerApi:{mine:q=>{reads.push(q);return Promise.resolve({items:[],total:0,page:1,limit:10});}},routerOverrides:{useSearchParams:()=>[query,()=>{}]}});
 const tree=h.render();h.flush();assert.equal(reads.length,0);assert.equal(find(tree,n=>n.props?.['aria-label']==='Lọc lịch hẹn'),null);assert.equal(find(tree,n=>n.props?.id===id).props.id,id);h.dispose();
});

test('switching appointment filter clears detail intent and resets pagination',async()=>{
 let query=new URLSearchParams();const routes=[],h=await catalogHarness('src/pages/Customer/CustomerBookings.jsx','default',{customerApi:{mine:async q=>({items:[],total:0,page:q.page,limit:10})},routerOverrides:{useSearchParams:()=>[query,q=>{routes.push(q);query=new URLSearchParams(q);}]}});
 h.render();h.flush();await settle();let tree=h.render();find(tree,n=>(n.type==='button'||(n.type?.name==='Button'||n.type?.displayName==='Button'))&&require('./presentation-harness.cjs').hasLabel(n,'Hoàn tất')).props.onClick();assert.deepEqual(JSON.parse(JSON.stringify(routes[0])),{tab:'completed'});tree=h.render();assert.equal(find(tree,n=>(n.type==='button'||(n.type?.name==='Button'||n.type?.displayName==='Button'))&&require('./presentation-harness.cjs').hasLabel(n,'Hoàn tất')).props['aria-pressed'],true);h.dispose();
});

 test('browser history query controls selected tab and hides previous results immediately',async()=>{
 let query=new URLSearchParams({tab:'all'});const reads=[];const h=await catalogHarness('src/pages/Customer/CustomerBookings.jsx','default',{customerApi:{mine:q=>new Promise(resolve=>reads.push({q,resolve}))},routerOverrides:{useSearchParams:()=>[query,q=>{query=new URLSearchParams(q);}]}});
 h.render();h.flush();reads[0].resolve({items:[],total:0,page:1,limit:10});await settle();h.render();query=new URLSearchParams({tab:'completed'});let tree=h.render();assert.equal(find(tree,n=>(n.type==='button'||(n.type?.name==='Button'||n.type?.displayName==='Button'))&&require('./presentation-harness.cjs').hasLabel(n,'Hoàn tất')).props['aria-pressed'],true);assert.equal(JSON.stringify(tree).includes('Chưa có lịch hẹn'),false);h.flush();assert.equal(reads[1].q.tab,'completed');h.dispose();
 });
