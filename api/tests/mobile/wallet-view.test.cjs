const {test}=require('node:test'),assert=require('node:assert/strict'),{setup,all,text}=require('./booking-ui-harness.cjs');
const data=()=>({simulation:true,internalTest:false,topUpProvider:'SEPAY_TEST',topUpAvailable:true,topUpLimits:{minimum:'1000',maximum:'500000'},wallet:{scope:'DEMO',availableVnd:'500000',heldVnd:'180000'},history:[],topUps:[],total:0,});
test('Mobile wallet masks balances on background/account switch and preserves exact top-up identity after lost ACK',async t=>{
 let fail=true;const posts=[];const h=setup({mode:'wallet',handle:(route,init)=>{
  if(route==='/wallet')return new Response(JSON.stringify(data()));
  if(route==='/wallet/topups'){posts.push(init);if(fail){fail=false;throw Error('TEST lost ACK');}return new Response(JSON.stringify({simulation:true}));}
 }});t.after(h.dispose);let tree=await h.paint();assert.match(text(tree),/500.000/);assert.doesNotMatch(text(tree),/MÔ PHỎNG|Demo mô phỏng|SePay Test/);
 const button=(tree,label)=>all(tree,'AppButton',p=>p.label===label)[0];
 button(tree,'Tạo yêu cầu nạp').props.onPress();tree=await h.paint();assert.ok(button(tree,'Kiểm tra lại yêu cầu nạp'));assert.equal(all(tree,'TextField')[0].props.editable,false);
 button(tree,'Kiểm tra lại yêu cầu nạp').props.onPress();tree=await h.paint();assert.equal(posts.length,2);assert.equal(posts[0].body,posts[1].body);assert.deepEqual(posts[0].headers,posts[1].headers);assert.equal(JSON.parse(posts[0].body).provider,'SEPAY_TEST');assert.ok(button(tree,'Tạo yêu cầu nạp'));
 h.emit('background');tree=await h.paint();assert.doesNotMatch(text(tree),/500.000/);h.emit('active');tree=await h.paint();assert.match(text(tree),/500.000/);h.client.clearApiSession();assert.doesNotMatch(text(h.render()),/500.000/);
});
