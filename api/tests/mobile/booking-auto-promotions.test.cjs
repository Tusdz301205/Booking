const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, all, text } = require('./booking-ui-harness.cjs');
const button = (tree, label) => all(tree, 'TouchableOpacity', p => p.accessibilityLabel === label)[0];
const reply = body => new Response(JSON.stringify(body));
const auto = (fixture, patch = {}) => ({ id: fixture.f.promotionId, businessId: fixture.business.id, branchId: fixture.branch.id, name: 'TEST ONLY automatic ten percent', code: 'AUTO10', type: 'PERCENT', value: '10.00', startsAt: '2026-10-01T00:00:00.000Z', endsAt: '2026-12-01T00:00:00.000Z', autoApply: true, targetMode: 'ALL', serviceTargets: [], comboTargets: [], ...patch });
const page = items => ({ items, total: items.length, page: 1, limit: 6, serverNow: '2026-10-18T00:00:00.000Z', pricing: 'CANDIDATES_ONLY' });
function unpromoted(fixture, body) { const quote = fixture.quote(body); for (const item of quote.items) { for (const key of ['promotionId', 'promotionNameSnapshot', 'promotionTypeSnapshot', 'promotionValueSnapshot']) delete item[key]; item.priceFinalSnapshot = item.priceOriginalSnapshot; item.discountSnapshot = '0.00'; } quote.totalEstimatedAmount = quote.totalOriginalAmount; quote.totalDiscountAmount = '0.00'; return quote; }
test('automatic discount is in the first bill before offer search and never requires entering its code', async t => {
 const h = setup({mode:'booking',handle:(route,init,fixture)=>route.startsWith('/promotions/')?reply(page([auto(fixture)])):undefined});t.after(h.dispose);
 let tree=await h.paint();assert.match(text(tree),/Đã áp dụng vào tổng tạm tính/);assert.match(text(tree),/90 đ/);assert.equal(all(tree,'TextInput',p=>p.accessibilityLabel==='Mã ưu đãi')[0].props.value,'');
 const before=h.calls.filter(c=>c.path==='/bookings/preview-price').length;button(tree,'Tìm ưu đãi của cơ sở').props.onPress();tree=await h.paint();assert.match(text(tree),/Đã áp dụng/);assert.equal(button(tree,'Dùng mã AUTO10'),undefined);assert.equal(h.calls.filter(c=>c.path==='/bookings/preview-price').length,before);
 assert.ok(h.calls.filter(c=>c.path==='/bookings/preview-price').every(c=>!('promotionCode'in JSON.parse(c.init.body))));
});
test('finding a newly available automatic offer rechecks the server price once and preserves the selected hour',async t=>{
 let active=false;const h=setup({mode:'booking',handle:(route,init,fixture)=>{if(route.startsWith('/promotions/')){active=true;return reply(page([auto(fixture)]));}if(route==='/bookings/preview-price')return reply(active?fixture.quote(JSON.parse(init.body)):unpromoted(fixture,JSON.parse(init.body)));}});t.after(h.dispose);
 let tree=await h.paint();assert.match(text(tree),/100 đ/);button(tree,'08:00, còn trống').props.onPress();tree=await h.paint();const before=h.calls.filter(c=>c.path==='/bookings/preview-price').length;
 button(tree,'Tìm ưu đãi của cơ sở').props.onPress();tree=await h.paint();assert.match(text(tree),/90 đ/);assert.match(text(tree),/Đã áp dụng vào tổng tạm tính/);assert.equal(button(tree,'08:00, còn trống').props.accessibilityState.checked,true);assert.equal(h.calls.filter(c=>c.path==='/bookings/preview-price').length,before+1);
 await h.paint();assert.equal(h.calls.filter(c=>c.path==='/bookings/preview-price').length,before+1);assert.equal(h.calls.some(c=>c.path==='/bookings'),false);
});
test('an automatic candidate that loses to the server price never becomes an applied badge or causes a refresh loop',async t=>{
 const candidateId=randomUUID();const h=setup({mode:'booking',handle:(route,init,fixture)=>route.startsWith('/promotions/')?reply(page([auto(fixture,{id:candidateId})])):undefined});t.after(h.dispose);
 let tree=await h.paint();button(tree,'Tìm ưu đãi của cơ sở').props.onPress();tree=await h.paint();const count=h.calls.filter(c=>c.path==='/bookings/preview-price').length;assert.match(text(tree),/Không giảm thêm/);assert.match(text(tree),/90 đ/);await h.paint();assert.equal(h.calls.filter(c=>c.path==='/bookings/preview-price').length,count);
});
test('branch offers targeting other services do not trigger automatic repricing of the current selection',async t=>{
 const h=setup({mode:'booking',handle:(route,init,fixture)=>route.startsWith('/promotions/')?reply(page([auto(fixture,{targetMode:'SELECTED',serviceTargets:[{id:fixture.services[1].id,name:fixture.services[1].name}]})])):undefined});t.after(h.dispose);
 // Multiple selections use the branch discovery endpoint, which may list offers for other services.
 h.props.route.params.serviceIds=[h.services[0].id,h.services[20].id];let tree=await h.paint();const before=h.calls.filter(c=>c.path==='/bookings/preview-price').length;button(tree,'Tìm ưu đãi của cơ sở').props.onPress();tree=await h.paint();assert.equal(h.calls.filter(c=>c.path==='/bookings/preview-price').length,before);
});
test('offer refresh preserves code/contact and all recurring occurrences use freshly priced automatic discounts',async t=>{
 const h=setup();t.after(h.dispose);let flow=await h.paint();flow.setPhone('0901234567');flow=await h.paint();flow.setConsent(true);flow=await h.paint();flow.selectSlot(flow.availability.slots[0]);flow=await h.paint();await flow.applyPromotion('GLOW20');flow=await h.paint();flow.setOccurrenceCount('2');flow=await h.paint();flow.setRecurring(true);flow=await h.paint();const start=flow.shownStart;
 assert.equal(flow.refreshPromotions(),true);flow=await h.paint();assert.equal(flow.shownStart,start);assert.equal(flow.form.phone,'0901234567');assert.equal(flow.form.consent,true);assert.equal(flow.form.promotionCode,'GLOW20');assert.equal(flow.recurrencePreview.occurrences.length,2);assert.ok(flow.recurrencePreview.occurrences.every(row=>row.quote.totalEstimatedAmount==='90.00'));assert.equal(flow.ready,true);
 flow.openReview();flow=await h.paint();await flow.submit();flow=await h.paint();assert.equal(flow.state.phase,'CREATED');const sent=JSON.parse(h.calls.find(c=>c.path==='/recurring').init.body);assert.equal(sent.promotionCode,'GLOW20');
});
test('stale offer refresh callbacks cannot reprice after background or a newer view',async t=>{
 const h=setup();t.after(h.dispose);let flow=await h.paint();const old=flow;h.emit('background');assert.equal(old.refreshPromotions(),false);h.emit('active');flow=await h.paint();const count=h.calls.length;assert.equal(old.refreshPromotions(),false);await h.paint();assert.equal(h.calls.length,count);
});
