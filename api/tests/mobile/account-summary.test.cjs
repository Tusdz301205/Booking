const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{setup,session,counts,all,settle}=require('./account-summary-fixture.cjs');
const row=(tree,label)=>{const found=[];function walk(n){if(!n||typeof n!=='object')return;if(Array.isArray(n))return n.forEach(walk);if(typeof n.type==='function'&&n.type.name==='ListRow'&&n.props.label===label)found.push(n);walk(n.props?.children);}walk(tree);return found[0];};
const text=tree=>all(tree,'Text').map(n=>n.props.children).flat().join(' '),button=(tree,label)=>all(tree,'Pressable',p=>p.accessibilityLabel===label)[0];
test('three original screen styles remain exact; Customer-only FAQ corrects obsolete workflows',()=>{
 for(const name of ['Account','Settings','Support'])require('./style-snapshot.cjs').assertCurrent('src/screens/'+name+'Screen.tsx');
 const s=setup({screen:'Support',guest:true});try{let t=s.frame();assert.equal(all(t,'Pressable').length,5);for(const n of all(t,'Pressable')){n.props.onPress();t=s.frame();}assert.match(text(t),/phiên bản web/);assert.doesNotMatch(text(t),/mã giảm giá|đăng nhập.*thợ/i);assert.equal(s.h.calls.length,0);}finally{s.dispose();}
});
test('summary uses exactly two bounded GETs and complete server totals independently of loaded rows',async()=>{
 const s=setup();try{const f=await s.paint();assert.equal(f.upcoming,26);assert.equal(f.savedTotal,37);assert.equal(s.h.calls.length,2);const urls=s.h.calls.map(c=>new URL(c.url));assert.equal(urls.find(u=>u.pathname.endsWith('booking-stats')).search,'');assert.deepEqual(Object.fromEntries(urls.find(u=>u.pathname.endsWith('saved-services')).searchParams),{page:'1',limit:'1'});assert.equal(f.stats.data.totalBookings,38);assert.equal(f.saved.data.items.length,1);}finally{s.dispose();}assert.equal(s.listeners.size,0);assert.equal(s.h.timers.size,0);
});
test('Account preserves identity, three tiles, current domain routes, one-language sheet and logout',async()=>{
 const s=setup({screen:'Account'});try{let t=await s.paint();assert.match(text(t),/26 sắp tới/);assert.match(text(t),/37 dịch vụ/);assert.match(text(t),new RegExp(s.client.getApiSession().user.fullName));
  for(const label of ['Lịch hẹn, 26 sắp tới','Đã lưu, 37 dịch vụ','Thông báo, Xem tất cả'])button(t,label).props.onPress();
  assert.deepEqual(s.nav.map(n=>n[0]),['LichHen','Favorites','Messages']);
  row(t,'Ngôn ngữ').props.onPress();t=s.frame();const sheet=all(t,'SelectListSheet')[0];assert.equal(sheet.props.visible,true);assert.deepEqual(Array.from(sheet.props.options),['Tiếng Việt (Việt Nam)']);sheet.props.onSelect();assert.equal(all(s.frame(),'SelectListSheet')[0].props.visible,false);
  all(t,'AppButton',p=>p.label==='Đăng xuất')[0].props.onPress();assert.equal(s.auth.logouts,1);assert.equal(s.client.getApiSession(),null);
 }finally{s.dispose();}
});
test('Guest Account hero routes Login/Register/public Support without private reads; old callbacks cannot cross login',async()=>{
 const s=setup({screen:'Account',guest:true});try{const t=await s.paint(),login=all(t,'AppButton',p=>p.label==='Đăng nhập')[0];login.props.onPress();all(t,'AppButton',p=>p.label==='Tạo tài khoản khách hàng')[0].props.onPress();row(t,'Trung tâm hỗ trợ').props.onPress();assert.deepEqual(s.nav.map(n=>n[0]),['Login','Register','Support']);assert.equal(s.h.calls.length,0);s.client.replaceApiSession(session());login.props.onPress();assert.equal(s.nav.length,3);}finally{s.dispose();}
});
test('Settings ChangePassword and logout are current Customer actions, with zero summary requests',async()=>{
 const s=setup({screen:'Settings'});try{const t=await s.paint(),change=row(t,'Đổi mật khẩu');change.props.onPress();assert.equal(s.nav[0][0],'ChangePassword');s.client.replaceApiSession(session());change.props.onPress();assert.equal(s.nav.length,1);assert.equal(s.h.calls.length,0);}finally{s.dispose();}
});
test('independent errors do not fabricate zero; explicit retry observes Retry-After without auto replay',async()=>{
 const s=setup();try{s.control.status.stats=429;s.control.headers.stats={'Retry-After':'3'};let f=await s.paint();assert.equal(f.upcoming,null);assert.equal(f.stats.phase,'ERROR');assert.equal(f.savedTotal,37);await f.reload();assert.equal(s.h.calls.filter(c=>c.url.includes('booking-stats')).length,1);s.h.advance(3001);s.control.status.stats=200;await s.frame().reload();await settle();f=s.frame();assert.equal(f.upcoming,26);}finally{s.dispose();}
 const q=setup({screen:'Account'});try{q.control.status.stats=503;q.control.status.saved=503;const t=await q.paint();assert.equal(all(t,'Notice').length,1);assert.match(text(t),/Chưa tải được/);assert.doesNotMatch(text(t),/0 dịch vụ|0 sắp tới/);}finally{q.dispose();}
});
test('Native/focus stop both reads and fence buffered success, stale navigation, unmount and Strict replay',async()=>{
 const s=setup();try{s.control.hold.add('stats');s.control.hold.add('saved');s.frame();await settle();assert.equal(s.control.pending.length,2);s.emit('background');for(const p of s.control.pending)assert.equal(p.signal.aborted,true);assert.equal(s.frame().upcoming,null);s.control.pending.forEach(p=>p.release());await settle();assert.equal(s.frame().savedTotal,null);s.emit('active');await s.paint();s.focus(false);assert.equal(s.frame().stats.phase,'SUSPENDED');s.focus(true);await s.paint();s.h.restart();await s.paint();}finally{s.dispose();}assert.equal(s.listeners.size,0);assert.equal(s.h.timers.size,0);assert.equal(s.h.late,0);
});
test('name publication and different Customer fence old reads/actions before rerender',async()=>{
 const s=setup({screen:'Account'});try{const t=await s.paint(),old=all(t,'AppButton',p=>p.label==='Đăng xuất')[0],owner=s.client.getApiSession(),lease=s.client.captureApiSession();s.client.replaceApiSession({...owner,user:{...owner.user,fullName:'TEST ONLY Changed'}},lease);old.props.onPress();assert.equal(s.auth.logouts,0);assert.equal(s.client.captureApiSession().generation,lease.generation+1);const next=await s.paint();assert.match(text(next),/TEST ONLY Changed/);s.client.replaceApiSession(session());all(next,'AppButton',p=>p.label==='Đăng xuất')[0].props.onPress();assert.equal(s.auth.logouts,0);}finally{s.dispose();}
});
test('grant expiry disables private Account callbacks immediately and clears visible PII at render',async()=>{
 const owner=session();owner.scopes=owner.scopes.map(scope=>({...scope,expiresAt:new Date(Date.parse('2026-10-18T00:00:00Z')+100).toISOString()}));const s=setup({screen:'Account',owner});try{const t=await s.paint(),logout=all(t,'AppButton',p=>p.label==='Đăng xuất')[0];s.h.advance(101);logout.props.onPress();assert.equal(s.auth.logouts,0);const expired=s.frame();assert.equal(text(expired).includes(owner.user.email),false);assert.equal(all(expired,'Notice').length,1);}finally{s.dispose();}
});
test('held reads terminate at 15 seconds without fake data or retry',async()=>{
 const s=setup();try{s.control.hold.add('stats');s.control.hold.add('saved');s.frame();await settle();s.h.advance(15001);await settle();const f=s.frame();assert.equal(f.stats.phase,'ERROR');assert.equal(f.saved.phase,'ERROR');assert.equal(f.upcoming,null);assert.equal(f.savedTotal,null);assert.equal(s.h.calls.length,2);s.control.pending.forEach(p=>{assert.equal(p.signal.aborted,true);p.release();});await settle();assert.equal(s.frame().upcoming,null);}finally{s.dispose();}assert.equal(s.h.late,0);
});
test('RECOVERY retry belongs only to current view and delayed logout cannot redirect newer Customer',async()=>{
 const s=setup({screen:'Settings',guest:true});try{s.auth.phase='RECOVERY';s.auth.canRetry=true;let t=s.frame();all(t,'Notice')[0].props.onAction();assert.equal(s.auth.retries,1);s.client.replaceApiSession(session());all(t,'Notice')[0].props.onAction();assert.equal(s.auth.retries,1);s.auth.canRetry=false;t=s.frame();let release;s.auth.logout=()=>{s.client.clearApiSession();return new Promise(r=>{release=r;});};all(t,'Notice')[0].props.onAction();s.client.replaceApiSession(session());release();await settle();assert.equal(s.nav.length,0);}finally{s.dispose();}
});
test('recovery begun before a focus round trip cannot redirect the returned screen',async()=>{
 const s=setup({screen:'Settings',guest:true});try{s.auth.phase='RECOVERY';let release;s.auth.logout=()=>{s.client.clearApiSession();return new Promise(r=>{release=r;});};all(s.frame(),'Notice')[0].props.onAction();s.focus(false);s.frame();s.focus(true);s.frame();release();await settle();assert.equal(s.nav.length,0);}finally{s.dispose();}
});
test('Guest Account and Settings show retained logout revocation warnings without private reads',()=>{
 for(const screen of ['Account','Settings']){const s=setup({screen,guest:true});try{s.auth.error='TEST ONLY server session revocation unconfirmed';const tree=s.frame();assert.equal(all(tree,'Notice')[0].props.message,s.auth.error);assert.equal(s.h.calls.length,0);}finally{s.dispose();}}
});
