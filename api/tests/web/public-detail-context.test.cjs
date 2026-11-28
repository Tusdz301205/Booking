const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{randomUUID}=require('node:crypto'),{load,web,find}=require('./presentation-harness.cjs');

test('detail anchors and related staff/service links retain the exact discovery query and page for Back',async()=>{
 const returnTo='/explore?serviceQuery=s%C6%A1n+gel&salonQuery=N%E1%BA%AFng+M%C3%B3ng&districtId='+randomUUID()+'&categoryId='+randomUUID()+'&page=3';
 let location={pathname:'/explore/services/'+randomUUID(),search:'?source=discovery',hash:'',state:{returnTo},key:'service'};
 const m=await load(path.join(web,'src/components/public/PublicDetailParts.jsx'),{routerOverrides:{useLocation:()=>location}});
 for(const hash of ['#detail-section-2','#detail-section-6']){
   const anchor=m.DetailLink({to:hash,children:'Ưu đãi'});assert.equal(anchor.props.to.pathname,location.pathname);assert.equal(anchor.props.to.search,location.search);assert.equal(anchor.props.to.hash,hash);assert.equal(anchor.props.state,location.state);
   location={...location,...anchor.props.to,state:anchor.props.state,key:hash};assert.equal(m.BackLink().props.to,returnTo);
 }
 const staff={id:randomUUID(),name:'Minh Châu'},service={id:randomUUID(),name:'Sơn gel',durationMinutes:60,price:'180000.00'};
 for(const [tree,target]of [[m.StaffDirectory({staff:[staff]}),'/explore/staff/'+staff.id],[m.ServiceDirectory({services:[service]}),'/explore/services/'+service.id]]){
   const related=find(tree,n=>n.props?.to===target),link=related.type(related.props);assert.equal(link.props.state,location.state);location={pathname:link.props.to,search:'',hash:'',state:link.props.state,key:target};assert.equal(m.BackLink().props.to,returnTo);
 }
 const dock=m.BookingDock({title:'Cơ sở',servicesAnchor:'detail-section-2'}),cta=find(dock,n=>n.props?.to==='#detail-section-2');assert.ok(cta);assert.equal(cta.type(cta.props).props.state,location.state);
});

test('detail Back rejects absent/foreign/management return targets while retaining a local discovery query',async()=>{
 let location={pathname:'/explore/services/'+randomUUID(),search:'',hash:'',state:null};
 const {BackLink}=await load(path.join(web,'src/components/public/PublicDetailParts.jsx'),{routerOverrides:{useLocation:()=>location}});
 for(const returnTo of [undefined,'https://evil.invalid/explore','//evil.invalid','/admin','/explore/../../admin','/explorer']){location.state={returnTo};assert.equal(BackLink().props.to,'/explore');}
 location.state={returnTo:'/explore?page=2&serviceQuery=gel%2B'};assert.equal(BackLink().props.to,location.state.returnTo);
});

test('public shell scrolls to a section after a same-hash navigation and ignores ordinary rerenders or missing targets',async()=>{
 let location={pathname:'/explore/services/'+randomUUID(),hash:'#detail-section-2',key:'first'},previous;const scrolled=[],focused=[];
 const m=await load(path.join(web,'src/components/layout/PublicShell.jsx'),{routerOverrides:{useLocation:()=>location},globals:{window:{requestAnimationFrame:fn=>fn()},document:{getElementById:id=>id==='detail-section-2'?{focus:options=>focused.push(options.preventScroll),scrollIntoView:options=>scrolled.push(options.block)}:null}},reactOverrides:{useEffect:(effect,deps)=>{if(!previous||deps.some((d,i)=>d!==previous[i])){previous=deps;effect();}}}});
 m.PublicShell({children:'Nội dung'});assert.deepEqual(scrolled,['start']);assert.deepEqual(focused,[true]);m.PublicShell({children:'Nội dung'});assert.equal(scrolled.length,1);
 location={...location,key:'second'};m.PublicShell({children:'Nội dung'});assert.equal(scrolled.length,2);assert.equal(focused.length,2);
 const section=(await load(path.join(web,'src/components/public/PublicDetailParts.jsx'))).Section({index:2,title:'Chuyên viên'});assert.equal(section.props.tabIndex,-1);
 location={...location,key:'third',hash:'#missing'};m.PublicShell({children:'Nội dung'});assert.equal(scrolled.length,2);
});
