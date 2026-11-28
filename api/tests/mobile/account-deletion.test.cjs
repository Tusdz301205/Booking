const {test}=require('node:test'),assert=require('node:assert/strict'),{setup,all,text}=require('./booking-ui-harness.cjs');
test('Account request uses protected API, clears confirmation password, and hides receipts after background or logout',async t=>{
 let status=null;const writes=[];const h=setup({mode:'deletion',handle:(route,init)=>{
  if(route.startsWith('/users/me/deletion-request')){if(init.method==='POST'){writes.push({route,body:JSON.parse(init.body)});status={id:'TEST-REQUEST',status:route.endsWith('/cancel')?'CANCELLED':'PENDING_REVIEW',createdAt:'2026-11-07T00:00:00Z'};}return new Response(JSON.stringify(init.method==='POST'?status:{request:status}));}
 }});t.after(h.dispose);let tree=await h.paint();
 all(tree,'TextField')[0].props.onChangeText('TEST-password');tree=await h.paint();all(tree,'AppButton',p=>p.label==='Gửi yêu cầu xóa tài khoản')[0].props.onPress();tree=await h.paint();
 assert.equal(writes.length,1);assert.deepEqual(writes[0].body,{currentPassword:'TEST-password'});assert.match(text(tree),/TEST-REQUEST/);assert.equal(all(tree,'TextField').length,0);
 const stale=all(tree,'AppButton',p=>p.label==='Rút yêu cầu')[0];h.emit('background');tree=await h.paint();assert.doesNotMatch(text(tree),/TEST-REQUEST/);stale.props.onPress();await h.paint();assert.equal(writes.length,1);
 h.emit('active');tree=await h.paint();all(tree,'AppButton',p=>p.label==='Rút yêu cầu')[0].props.onPress();tree=await h.paint();assert.equal(writes.length,2);assert.equal(all(tree,'TextField')[0].props.value,'');
 h.client.clearApiSession();tree=await h.paint();assert.doesNotMatch(text(tree),/TEST-REQUEST/);assert.equal(all(tree,'TextField').length,0);
});
