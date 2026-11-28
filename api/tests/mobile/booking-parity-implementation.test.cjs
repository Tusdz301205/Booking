const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {setup,all,text}=require('./booking-ui-harness.cjs'),{load}=require('./source-harness.cjs');
async function filled(h){let f=await h.paint();f.setPhone('0901234567');f=await h.paint();f.setConsent(true);f=await h.paint();f.selectSlot(f.availability.slots[0]);return h.paint();}
const reply=(value,status=200)=>new Response(JSON.stringify(value),{status});

test('preview/create/recurring normalize and retain a manual code; omitted code keeps legacy body shape',()=>{
 const p=load('src/utils/pricePreviewContract.ts'),b=load('src/utils/bookingCreateContract.ts'),r=load('src/utils/recurringCreateContract.ts'),recipe={branchId:randomUUID(),selections:[{serviceId:randomUUID(),quantity:1}]},contact={name:'Test Customer',phone:'0901234567',email:'customer@example.invalid'};
 assert.equal(p.pricePreviewInput({...recipe,promotionCode:' glow20 '}).promotionCode,'GLOW20');assert.ok(!('promotionCode'in p.pricePreviewInput(recipe)));
 assert.equal(b.bookingCreateInput({...recipe,promotionCode:'glow20',startAt:'2026-11-01T09:00:00+07:00',contact}).promotionCode,'GLOW20');
 const plan=r.recurringCreateInput({...recipe,promotionCode:'glow20',frequency:'WEEKLY',startDate:'2026-11-01',preferredTime:'09:00',occurrenceCount:2,staffMode:'ANY_AVAILABLE',contact});assert.equal(plan.promotionCode,'GLOW20');assert.equal(plan.contact.email,contact.email);
 for(const code of [null,'',1,'a','with space','X'.repeat(33)])assert.throws(()=>p.pricePreviewInput({...recipe,promotionCode:code}));
});

test('email validation and explicit consent gate review; create receives email and selected code',async t=>{
 const h=setup();t.after(h.dispose);let f=await h.paint();f.setPhone('0901234567');f=await h.paint();f.selectSlot(f.availability.slots[0]);f=await h.paint();assert.equal(f.ready,false);f.setConsent(true);f=await h.paint();assert.equal(f.ready,true);
 f.setEmail('invalid email');f=await h.paint();assert.equal(f.ready,false);f.setEmail('customer@example.invalid');f=await h.paint();const start=f.selectedSlot.start;
 await f.applyPromotion(' glow20 ');f=await h.paint();assert.equal(f.form.promotionCode,'GLOW20');assert.equal(f.selectedSlot.start,start);assert.equal(f.ready,true);
 f.openReview();f=await h.paint();await f.submit();f=await h.paint();assert.equal(f.state.phase,'CREATED');const body=JSON.parse(h.calls.find(c=>c.path==='/bookings').init.body);assert.equal(body.promotionCode,'GLOW20');assert.equal(body.contact.email,'customer@example.invalid');
});

test('invalid codes leave the selected code and exact slot intact; removal rechecks without losing time',async t=>{
 const h=setup({handle:(route,init)=>route==='/bookings/preview-price'&&JSON.parse(init.body).promotionCode==='INVALID'?reply({message:'Mã không hợp lệ'},400):undefined});t.after(h.dispose);
 let f=await filled(h);await f.applyPromotion('GLOW20');f=await h.paint();const start=f.selectedSlot.start;await f.applyPromotion('INVALID');f=await h.paint();assert.equal(f.form.promotionCode,'GLOW20');assert.equal(f.error.status,400);assert.equal(f.selectedSlot.start,start);
 await f.applyPromotion('');f=await h.paint();assert.equal(f.form.promotionCode,'');assert.equal(f.selectedSlot.start,start);assert.equal(f.ready,true);
});

test('slow code checks block edits/submission; timeout and late responses cannot apply or create',async t=>{
 let intercept=false,release,seen;const gate=new Promise(r=>release=r),arrived=new Promise(r=>seen=r);const h=setup({handle:async(route,init)=>{if(intercept&&route==='/bookings/preview-price'&&JSON.parse(init.body).promotionCode){seen();await gate;}}});t.after(()=>{release();h.dispose();});let f=await filled(h);intercept=true;const pending=f.applyPromotion('GLOW20');await arrived;f=await h.paint();assert.equal(f.locked,true);assert.equal(f.ready,false);f.setEmail('changed@example.invalid');const blockedSubmit=f.submit();assert.equal(h.calls.some(c=>c.path==='/bookings'),false);h.advance(15000);await pending;await blockedSubmit;f=await h.paint();assert.equal(f.locked,false);assert.equal(f.form.promotionCode,'');release();f=await h.paint();assert.equal(f.form.promotionCode,'');assert.notEqual(f.form.email,'changed@example.invalid');
});

test('a code response from an old Customer session is discarded',async t=>{
 let intercept=false,release,seen;const gate=new Promise(r=>release=r),arrived=new Promise(r=>seen=r);const h=setup({handle:async(route,init)=>{if(intercept&&route==='/bookings/preview-price'&&JSON.parse(init.body).promotionCode){seen();await gate;}}});t.after(()=>{release();h.dispose();});let f=await filled(h);intercept=true;const pending=f.applyPromotion('GLOW20');await arrived;h.client.clearApiSession();await h.paint();release();await pending;f=await h.paint();assert.equal(f.form.promotionCode,'');assert.equal(f.ready,false);assert.equal(h.calls.some(c=>c.path==='/bookings'),false);
});

test('combo quantity expands quote and slot timeline and survives whole-plan creation',async t=>{
 const h=setup();t.after(h.dispose);h.props.route.params={branchId:h.branch.id,comboId:h.combo.id};let f=await h.paint();f.setComboQuantity(2);f=await filled(h);assert.equal(f.quote.items.length,4);assert.equal(f.quote.durationMinutes,20);assert.equal(f.recipe.selections[0].quantity,2);
 f.setComboQuantity(51);f=await h.paint();assert.equal(f.form.comboQuantity,2);await f.applyPromotion('GLOW20');f=await h.paint();f.setOccurrenceCount('2');f=await h.paint();f.setRecurring(true);f=await h.paint();assert.equal(f.ready,true);f.openReview();f=await h.paint();await f.submit();f=await h.paint();assert.equal(f.state.phase,'CREATED');const body=JSON.parse(h.calls.find(c=>c.path==='/recurring').init.body);assert.equal(body.promotionCode,'GLOW20');assert.equal(body.selections[0].quantity,2);assert.equal(h.calls.some(c=>c.path==='/bookings'),false);
});

test('UNKNOWN replay preserves code/email/body/key and cannot accept another code',async t=>{
 let dropped=false;const h=setup({handle:route=>{if(route==='/bookings'&&!dropped){dropped=true;throw Error('lost response');}}});t.after(h.dispose);let f=await filled(h);await f.applyPromotion('GLOW20');f=await h.paint();f.openReview();f=await h.paint();await f.submit();f=await h.paint();assert.equal(f.state.phase,'UNKNOWN');const first=h.calls.find(c=>c.path==='/bookings');await f.applyPromotion('GLOW30');f=await h.paint();assert.equal(f.form.promotionCode,'GLOW20');await f.retry();f=await h.paint();assert.equal(f.state.phase,'CREATED');const posts=h.calls.filter(c=>c.path==='/bookings');assert.equal(posts.length,2);assert.equal(posts[1].init.body,first.init.body);assert.equal(posts[1].init.headers.get('Idempotency-Key'),first.init.headers.get('Idempotency-Key'));
});

test('bill retains prior display during refresh while stale confirmation stays disabled',async t=>{
 let intercept=false,release,seen;const gate=new Promise(r=>release=r),arrived=new Promise(r=>seen=r),h=setup({handle:async route=>{if(intercept&&route==='/bookings/preview-price'){seen();await gate;}}});t.after(()=>{release();h.dispose();});let f=await filled(h);const amount=f.quote.totalEstimatedAmount;intercept=true;f.refreshPrice();await arrived;f=await h.paint();assert.equal(f.quote.totalEstimatedAmount,amount);assert.equal(f.billUpdating,true);assert.equal(f.ready,false);release();f=await h.paint();assert.equal(f.billUpdating,false);
});

test('actual component tree exposes email, consent, promotion input/search and cost summary',async t=>{
 const h=setup({mode:'booking'});t.after(h.dispose);const tree=await h.paint();assert.ok(all(tree,'TextInput',p=>p.accessibilityLabel==='Email liên hệ').length);assert.ok(all(tree,'TextInput',p=>p.accessibilityLabel==='Mã ưu đãi').length);assert.ok(all(tree,'TouchableOpacity',p=>p.accessibilityLabel==='Đồng ý xử lý thông tin đặt lịch').length);assert.match(text(tree),/Tóm tắt chi phí/);assert.match(text(tree),/Nhân viên/);assert.doesNotMatch(text(tree),/da nhạy cảm/);
});

test('promotion search is anonymous, paginated, scoped and applies a chosen manual offer',async t=>{
 const rows=Array.from({length:7},(_,i)=>({id:`aaaaaaaa-aaaa-4aaa-8aaa-${String(i+1).padStart(12,'0')}`,name:'Ưu đãi '+(i+1),code:'GLOW'+(i+1),type:'PERCENT',value:'20.00',startsAt:'2026-10-01T00:00:00.000Z',endsAt:'2026-12-01T00:00:00.000Z',autoApply:false,targetMode:'ALL',serviceTargets:[],comboTargets:[]}));
 const h=setup({mode:'booking',handle:(route,init,fixture,call)=>{
   if(route.startsWith('/promotions/service/')){const url=new URL(call.url),page=Number(url.searchParams.get('page')),search=url.searchParams.get('search'),items=search==='NONE'?[]:rows.slice((page-1)*6,page*6).map(p=>({...p,businessId:fixture.business.id,branchId:fixture.branch.id}));return reply({items,page,limit:6,total:search==='NONE'?0:7,serverNow:'2026-10-18T00:00:00.000Z',pricing:'CANDIDATES_ONLY'});}
 }});t.after(h.dispose);
 const press=(tree,label)=>{const row=all(tree,'TouchableOpacity',p=>p.accessibilityLabel===label)[0];assert.ok(row,label);assert.notEqual(row.props.disabled,true,label);row.props.onPress();};
 let tree=await h.paint();press(tree,'Tìm ưu đãi của cơ sở');tree=await h.paint();assert.match(text(tree),/GLOW1/);const first=h.calls.find(c=>c.path.startsWith('/promotions/'));assert.equal(first.init.credentials,'omit');assert.equal(first.init.headers.has('Authorization'),false);assert.equal(new URL(first.url).searchParams.get('includeCodes'),'true');
 press(tree,'Trang ưu đãi sau');tree=await h.paint();assert.match(text(tree),/GLOW7/);press(tree,'Dùng mã GLOW7');tree=await h.paint();assert.match(text(tree),/Đã chọn: GLOW7/);
 // Applying a code temporarily suspends discovery; reopening still stays scoped.
 all(tree,'TextInput',p=>p.accessibilityLabel==='Tìm tên hoặc mã ưu đãi')[0].props.onChangeText('NONE');tree=await h.paint();press(tree,'Tìm ưu đãi');tree=await h.paint();assert.match(text(tree),/Chưa có ưu đãi phù hợp/);assert.ok(h.calls.some(c=>c.path.startsWith('/promotions/')&&new URL(c.url).searchParams.get('search')==='NONE'));
});

test('manual code updates displayed price and the fresh preflight keeps the same discount',async t=>{
 const h=setup({handle:(route,init,fixture)=>{if(route==='/bookings/preview-price'&&JSON.parse(init.body).promotionCode==='GLOW20'){const q=fixture.quote(JSON.parse(init.body));for(const line of q.items){line.priceFinalSnapshot='80.00';line.discountSnapshot='20.00';line.promotionNameSnapshot='Ưu đãi GLOW20';}q.totalDiscountAmount=(q.items.length*20).toFixed(2);q.totalEstimatedAmount=(q.items.length*80).toFixed(2);return reply(q);}}});t.after(h.dispose);
 let f=await filled(h);assert.equal(f.quote.totalEstimatedAmount,'90.00');await f.applyPromotion('GLOW20');f=await h.paint();assert.equal(f.quote.totalEstimatedAmount,'80.00');f.openReview();f=await h.paint();await f.submit();f=await h.paint();assert.equal(f.state.phase,'CREATED');assert.equal(f.quote.totalEstimatedAmount,'80.00');
});

test('recurring preview projects limits safely and rejects malformed limit fields',async t=>{
 let malformed=false;const limits={bookingHorizonDays:90,leadTimeMinutes:60,maxFutureBookings:12,maxPendingBookings:3,confirmationMode:'MANUAL',futureBookingCount:1,pendingBookingCount:0};
 const h=setup({handle:(route,init,fixture)=>route==='/recurring/preview'?reply({...fixture.recurrence(JSON.parse(init.body)),bookingLimits:{...limits,...(malformed?{futureBookingCount:-1}:{})}}):undefined});t.after(h.dispose);
 let f=await filled(h);f.setRecurring(true);f=await h.paint();assert.deepEqual(JSON.parse(JSON.stringify(f.recurrencePreview.bookingLimits)),limits);malformed=true;f.refreshRecurrence();f=await h.paint();assert.equal(f.ready,false);assert.ok(f.recurrence.error);
});

test('a failed price reload stops the loading status, hides stale totals and keeps confirmation blocked',async t=>{
 let fail=false;const h=setup({handle:route=>fail&&route==='/bookings/preview-price'?reply({message:'Giá chưa tải được'},503):undefined});t.after(h.dispose);let f=await filled(h);assert.ok(f.quote);fail=true;f.refreshPrice();f=await h.paint();assert.ok(f.price.error);assert.equal(f.billUpdating,false);assert.equal(f.quote,undefined);assert.equal(f.ready,false);
});

test('restoring a code-selected time never revives a slot that disappeared during repricing',async t=>{
 let empty=false;const h=setup({handle:(route,init,fixture)=>empty&&route==='/bookings/available-slots'?reply({...fixture.slots(JSON.parse(init.body)),slots:[]}):undefined});t.after(h.dispose);let f=await filled(h);empty=true;await f.applyPromotion('GLOW20');f=await h.paint();assert.equal(f.form.promotionCode,'GLOW20');assert.equal(f.selectedSlot,undefined);assert.equal(f.ready,false);f.openReview();f=await h.paint();await f.submit();assert.equal(h.calls.some(c=>c.path==='/bookings'),false);
});
