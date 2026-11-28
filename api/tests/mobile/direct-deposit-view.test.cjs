const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{setup,all,text}=require('./booking-ui-harness.cjs');
const row=()=>({id:randomUUID(),bookingId:randomUUID(),status:'AWAITING_PAYMENT',version:0,environment:'test',bankCode:'ACB',accountName:'TEST OWNER',accountNumber:'0000000001',paymentCode:'GM'+'A'.repeat(24),amountVnd:'30',remainingVnd:'70',totalVnd:'100',expiresAt:'2035-01-01T00:00:00Z',qrUrl:null,canPay:true,cancellationHours:2,storeReceivedAt:null,refunds:[]});
function harness(deposit,handler){const h=setup({mode:'deposit',handle:(route,init)=>{if(handler){const result=handler(route,init);if(result)return result;}if(route==='/payments/bookings/'+deposit.bookingId+'/deposit')return new Response(JSON.stringify({role:'CUSTOMER',deposit,serverNow:'2026-10-30T00:00:00Z'}));}});h.props.bookingId=deposit.bookingId;return h;}
test('Mobile deposit distinguishes test money, polls while active and masks bank information on background/focus/session loss',async t=>{
 const d=row(),h=harness(d);t.after(h.dispose);let tree=await h.paint();assert.match(text(tree),/THỬ NGHIỆM/);assert.ok(text(tree).includes(d.paymentCode));assert.equal(all(tree,'Image').length,0);
 const count=()=>h.calls.filter(c=>c.path.includes('/payments/')).length,initial=count();h.advance(7000);await h.paint();assert.equal(count(),initial+1);
 h.emit('background');tree=await h.paint();assert.equal(text(tree),'');h.advance(7000);await h.paint();assert.equal(count(),initial+1);
 h.emit('active');await h.paint();h.setFocused(false);assert.equal(text(h.render()),'');await h.paint();h.setFocused(true);await h.paint();h.client.clearApiSession();assert.equal(text(h.render()),'');
});
test('Mobile shows live QR while awaiting payment and removes it when the server reports paid',async t=>{
 const d={...row(),environment:'live',qrUrl:'https://vietqr.app/img?acc=0000000001&bank=ACB&amount=30'},h=harness(d);t.after(h.dispose);let tree=await h.paint();assert.equal(all(tree,'Image')[0].props.source.uri,d.qrUrl);
 d.status='PAID';d.version++;d.canPay=false;d.qrUrl=null;h.advance(7000);tree=await h.paint();assert.equal(all(tree,'Image').length,0);assert.match(text(tree),/Đã nhận cọc/);assert.doesNotMatch(text(tree),/THỬ NGHIỆM/);
});
