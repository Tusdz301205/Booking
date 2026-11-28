const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
test('manual promotion code travels through preview, create and recurring contracts',async()=>{
  const {pricePreviewInput}=await import('../src/utils/customerBooking/pricePreviewContract.js'),{bookingCreateInput}=await import('../src/utils/customerBooking/bookingCreateContract.js'),{recurringPreviewInput}=await import('../src/utils/customerBooking/recurringPreviewContract.js'),{recurringCreateInput}=await import('../src/utils/customerBooking/recurringCreateContract.js');
  const recipe={branchId:randomUUID(),selections:[{serviceId:randomUUID(),quantity:1}],promotionCode:'glow20'},contact={name:'Test Customer',phone:'0901234567'};
  assert.equal(pricePreviewInput(recipe).promotionCode,'GLOW20');assert.equal(bookingCreateInput({...recipe,contact,startAt:'2026-11-01T09:00:00+07:00'}).promotionCode,'GLOW20');
  const recurring={...recipe,frequency:'WEEKLY',startDate:'2026-11-01',preferredTime:'09:00',occurrenceCount:2,staffMode:'ANY_AVAILABLE'};
  assert.equal(recurringPreviewInput(recurring).promotionCode,'GLOW20');assert.equal(recurringCreateInput({...recurring,contact}).promotionCode,'GLOW20');
  assert.ok(!('promotionCode'in pricePreviewInput({branchId:recipe.branchId,selections:recipe.selections})));for(const code of ['',null,'1','not a code',5])assert.throws(()=>pricePreviewInput({...recipe,promotionCode:code}));
});
test('owner promotion metadata uppercases code and permits clearing it on edit',async()=>{
  const {promotionMetadata}=await import('../src/components/promotions/promotionPayload.js'),form={name:'Ưu đãi',type:'PERCENT',value:'20',startsAt:'2026-11-01T09:00',endsAt:'2026-12-01T09:00',active:true,autoApply:false,code:'glow20'};
  assert.equal(promotionMetadata(form).code,'GLOW20');assert.equal(promotionMetadata({...form,code:''}).code,null);assert.throws(()=>promotionMetadata({...form,code:'not valid!'}));
});
