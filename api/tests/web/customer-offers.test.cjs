const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),path=require('node:path');
const {catalogHarness}=require('./catalog-harness.cjs'),{find,load,web}=require('./presentation-harness.cjs');
const settle=()=>new Promise(r=>setImmediate(r)),plain=x=>JSON.parse(JSON.stringify(x));
const promotion=()=>{const businessId=randomUUID(),branchId=randomUUID();return {id:randomUUID(),businessId,branchId,business:{id:businessId,name:'Salon công khai'},branch:{id:branchId,businessId,name:'Chi nhánh công khai'},discoveryBranch:{id:branchId,businessId,name:'Chi nhánh công khai'},name:'Ưu đãi chăm sóc',type:'PERCENT',value:'15.00',startsAt:'2026-10-01T00:00:00Z',endsAt:'2026-11-01T00:00:00Z',autoApply:true,targetMode:'ALL',serviceTargets:[],comboTargets:[]};};
const candidates=(items=[],page=1,total=items.length)=>({items,page,total,limit:10,serverNow:'2026-10-20T00:00:00Z',pricing:'CANDIDATES_ONLY'});
async function setup(){const requests=[],h=await catalogHarness('src/pages/Customer/CustomerOffers.jsx','default',{publicApi:{promotionFeed:q=>new Promise((resolve,reject)=>requests.push({q,resolve,reject})),businesses:()=>{throw Error('Must not crawl salons');},branches:()=>{throw Error('Must not crawl branches');}}});return {...h,requests,cycle(){const t=h.render();h.flush();return t;},async reply(i,v){requests[i].resolve(v);await settle();}};}
const button=(tree,name)=>find(tree,n=>n.type==='button'&&n.props.children===name);
const pager=tree=>find(tree,n=>n.type?.name==='Pager');

test('opening offers immediately reads one promotion feed and shows cards without salon/branch selection',async()=>{
 const h=await setup();h.cycle();assert.deepEqual(plain(h.requests[0].q),{page:1,limit:10});await h.reply(0,candidates([promotion()]));const tree=h.render();assert.ok(find(tree,n=>n.type?.name==='OfferCard'));assert.equal(find(tree,n=>n.type==='form'),null);assert.equal(pager(tree),null);assert.equal(JSON.stringify(tree).includes('Chọn salon'),false);h.dispose();
});
test('feed pagination is bounded; stale callbacks and replies cannot replace newer content',async()=>{
 const h=await setup();h.cycle();await h.reply(0,candidates([promotion()],1,21));let tree=h.render(),p=pager(tree).props;
 for(const invalid of [0,4,1.5,'2',100001])p.onPage(invalid);h.cycle();assert.equal(h.requests.length,1);p.onPage(2);tree=h.cycle();assert.equal(find(tree,n=>n.type?.name==='OfferCard'),null);p.onPage(1);h.cycle();assert.equal(h.requests.length,2);assert.equal(h.requests[1].q.page,2);await h.reply(1,candidates([promotion()],2,21));tree=h.render();pager(tree).props.onPage(3);h.cycle();h.dispose();await h.reply(2,candidates([promotion()],3,21));assert.equal(find(h.render(),n=>n.type?.name==='OfferCard'),null);
});
test('feed validates public provenance, dates, target IDs and candidate-only pricing',async()=>{
 const h=await setup(),item=promotion(),verify=v=>h.module.feedEnvelope(v,{page:1,limit:10});assert.equal(verify(candidates([item])).items.length,1);
 for(const patch of [{businessId:randomUUID()},{branchId:randomUUID()},{discoveryBranch:{...item.discoveryBranch,businessId:randomUUID()}},{autoApply:false},{value:'101.00'},{value:'0.00'},{endsAt:'2026-10-19T00:00:00Z'},{targetMode:'SELECTED',serviceTargets:[{id:'javascript:bad',name:'Bad'}]}])assert.throws(()=>verify(candidates([{...item,...patch}])));
 assert.throws(()=>verify({...candidates([item]),pricing:'FINAL_PRICE'}));assert.throws(()=>verify({...candidates([item]),page:2}));h.dispose();
});
test('simple tickets keep conditions collapsed and one clear CTA with valid service/combo/branch links',async()=>{
 const h=await setup(),item=promotion();let card=h.module.OfferCard({item});assert.equal(find(card,n=>n.type==='details').props.open,undefined);assert.equal(find(card,n=>n.props?.className==='bb-offer-ticket__cta').props.to,'/explore/branches/'+item.branchId);assert.equal(find(card,n=>n.type==='button'),null);
 const serviceId=randomUUID(),comboId=randomUUID();card=h.module.OfferCard({item:{...item,targetMode:'SELECTED',serviceTargets:[{id:serviceId,name:'Dịch vụ'}],comboTargets:[{id:comboId,name:'Combo'}]}});assert.equal(find(card,n=>n.props?.className==='bb-offer-ticket__cta').props.to,'/explore/services/'+serviceId);assert.ok(find(card,n=>n.props?.to==='/customer/book?comboId='+comboId));
 card=h.module.OfferCard({item:{...item,targetMode:'SELECTED',serviceTargets:[],comboTargets:[{id:comboId,name:'Combo'}]}});assert.equal(find(card,n=>n.props?.className==='bb-offer-ticket__cta').props.to,'/customer/book?comboId='+comboId);h.dispose();
});
test('feed error offers retry; empty feed is honest without picker or fake vouchers',async()=>{
 const h=await setup();h.cycle();h.requests[0].reject(Error('offline'));await settle();const status=find(h.render(),n=>n.type?.name==='ResourceStatus');button(status.type(status.props),'Thử lại').props.onClick();await h.reply(1,candidates([]));const tree=h.render(),empty=find(tree,n=>n.type?.name==='ResourceStatus');assert.ok(JSON.stringify(empty.type(empty.props)).includes('Chưa có ưu đãi'));assert.equal(find(tree,n=>n.type?.name==='OfferCard'),null);h.dispose();
});
test('offers route is customer account.self protected and safe return only accepts the exact workspace path',async()=>{
 const h=await setup(),app=await load(path.join(web,'src/App.jsx'),{state:{}}),route=find(app.AppRoutes(),n=>n.props?.path==='/customer/offers');assert.equal(route.props.element.props.role,'customer');assert.equal(route.props.element.props.permission,'account.self');
 const intent=await load(path.join(web,'src/utils/registrationIntent.js')),user={sessionType:'customer'};
 assert.equal(intent.sessionReturnPath(user,{state:{from:'/customer/offers'}}),'/customer/offers');for(const from of ['/customer/offers/evil','//evil.invalid/customer/offers','/salon/promotions'])assert.equal(intent.sessionReturnPath(user,{state:{from}}),'/customer/bookings');h.dispose();
});


test('expiring offers cannot strand a later page: previous returns to the last valid page',async()=>{
 const h=await setup();h.cycle();await h.reply(0,candidates([promotion()],1,35));pager(h.render()).props.onPage(4);h.cycle();await h.reply(1,candidates([],4,0));const tree=h.render(),p=pager(tree);assert.ok(p);const previous=button(p.type(p.props),'Trang trước');assert.equal(previous.props.disabled,false);previous.props.onClick();h.cycle();assert.equal(h.requests[2].q.page,1);h.dispose();
});
