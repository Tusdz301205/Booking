const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');

test('Premium combo allocation preserves exact cents, zero bases and precision limits',async()=>{
  const {allocateComboPrice}=await import('../../dist/bookings/combo-timeline.js');
  const {Prisma}=await import('../../dist/generated/prisma/client.js');
  const run=(prices,target)=>allocateComboPrice(prices.map(p=>new Prisma.Decimal(p)),new Prisma.Decimal(target)).map(p=>p.toFixed(2));
  assert.deepEqual(run(['10','10','30'],'60.01'),['12.00','12.00','36.01']);
  assert.deepEqual(run(['0','0','0'],'0.05'),['0.02','0.02','0.01']);
  assert.deepEqual(run(['0','10'],'15'),['0.00','15.00']);
  assert.deepEqual(run(['0.01','0.01','0.01'],'0.02'),['0.01','0.01','0.00']);
  for(const [prices,target] of [[['-1'],'1'],[['0.001'],'1'],[['1'],'1000000000000'],[['999999999999.99','0.01'],'1']])assert.throws(()=>run(prices,target));
});

test('Premium combo preview uses package bases with nonnegative discounts and supports subsequent promotions',async()=>{
  const {Prisma}=await import('../../dist/generated/prisma/client.js');
  const {loadComboTimeline}=await import('../../dist/bookings/combo-timeline.js');
  const {priceStandaloneUnits}=await import('../../dist/bookings/booking-pricing.js');
  const {applyBookingPromotions}=await import('../../dist/promotions/booking-promotion-prices.js');
  const branch={id:randomUUID(),businessId:randomUUID()},comboId=randomUUID(),serviceId=randomUUID(),now=new Date('2026-10-27T00:00:00Z');
  let catalogPrice='10',packagePrice='25',promotions=[];
  const tx={combo:{findFirst:async()=>({id:comboId,name:'Premium package',price:new Prisma.Decimal(packagePrice),combo_service_combo:[{sortOrder:0,quantity:2,variantId:null,variant:null,service:{id:serviceId,branchId:branch.id,name:'Service',price:new Prisma.Decimal(catalogPrice),durationMinutes:30,categoryId:randomUUID(),category:{name:'Category'}}}]})},promotion:{findMany:async()=>promotions}};
  const price=async()=>{
    const {units}=await loadComboTimeline(tx,branch.id,{comboId,quantity:2},0);
    return applyBookingPromotions(tx,branch,units,priceStandaloneUnits(units),now);
  };
  let quote=await price();
  assert.equal(quote.totalOriginalAmount,'50.00');assert.equal(quote.totalEstimatedAmount,'50.00');assert.equal(quote.totalDiscountAmount,'0.00');
  assert.ok(quote.items.every(item=>item.priceOriginalSnapshot===item.priceFinalSnapshot&&item.discountSnapshot==='0.00'));
  promotions=[{id:randomUUID(),name:'Package offer',businessId:branch.businessId,branchId:branch.id,type:'PERCENT',value:new Prisma.Decimal(10),startsAt:new Date(+now-1000),endsAt:new Date(+now+1000),active:true,autoApply:true,deletedAt:null,targetMode:'SELECTED',promotion_service_promotion:[],promotion_combo_promotion:[{comboId}]}];
  quote=await price();assert.equal(quote.totalEstimatedAmount,'45.00');assert.equal(quote.totalDiscountAmount,'5.00');
  promotions=[];catalogPrice='0';packagePrice='0.05';quote=await price();assert.equal(quote.totalEstimatedAmount,'0.10');assert.equal(quote.totalDiscountAmount,'0.00');
  catalogPrice='10';packagePrice='15';quote=await price();assert.equal(quote.totalOriginalAmount,'40.00');assert.equal(quote.totalEstimatedAmount,'30.00');assert.equal(quote.totalDiscountAmount,'10.00');
});
