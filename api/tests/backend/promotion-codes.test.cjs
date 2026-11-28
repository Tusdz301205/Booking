const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
require('reflect-metadata');

test('owner DTO normalizes codes, rejects bad formats, and supports clearing on patch',async()=>{
  const {plainToInstance}=require('class-transformer'),{validate}=require('class-validator'),{PatchPromotion}=await import('../../dist/promotions/dto/promotion.dto.js');
  const row=plainToInstance(PatchPromotion,{code:' glow20 '});assert.equal(row.code,'GLOW20');assert.deepEqual(await validate(row),[]);
  assert.deepEqual(await validate(plainToInstance(PatchPromotion,{code:null})),[]);
  for(const code of ['',5,'bad code','<script>','a'.repeat(33)])assert.ok((await validate(plainToInstance(PatchPromotion,{code}))).length);
});

test('public lookup searches names/codes in the current branch; older clients remain automatic-only',async()=>{
  const {PublicPromotionsService}=await import('../../dist/promotions/public-promotions.service.js');
  const branch={id:randomUUID(),businessId:randomUUID()},queries=[];
  const tx={$executeRawUnsafe:async()=>1,branch:{findFirst:async()=>branch},promotion:{count:async({where})=>{queries.push(where);return 0;},findMany:async()=>[]}};
  const service=new PublicPromotionsService({client:{$transaction:work=>work(tx)}});
  await service.list('BRANCH',branch.id,{page:1,limit:6,search:'glow',includeCodes:true});
  assert.equal(queries[0].businessId,branch.businessId);assert.equal(queries[0].active,true);assert.equal(queries[0].deletedAt,null);assert.equal(queries[0].autoApply,undefined);assert.deepEqual(queries[0].OR,[{name:{contains:'glow',mode:'insensitive'}},{code:{contains:'glow',mode:'insensitive'}}]);assert.deepEqual(queries[0].AND[0],{OR:[{branchId:null},{branchId:branch.id}]});
  await service.list('BRANCH',branch.id,{page:1,limit:6});assert.equal(queries[1].autoApply,true);
});

test('manual promotion requires explicit code, retains better automatic price and does not stack',async()=>{
  const {Prisma}=await import('../../dist/generated/prisma/client.js'),{pricePromotionGroups}=await import('../../dist/promotions/promotion-pricing.js');
  const businessId=randomUUID(),branchId=randomUUID(),serviceId=randomUUID(),now=new Date('2026-10-27T00:00Z'),D=v=>new Prisma.Decimal(v);
  const group={businessId,branchId,comboId:null,units:[{serviceId,price:D(100)}]},offer={id:randomUUID(),name:'Code',businessId,branchId,type:'PERCENT',value:D(20),startsAt:new Date(+now-1),endsAt:new Date(+now+1000),active:true,autoApply:false,deletedAt:null,targetMode:'ALL',serviceIds:[],comboIds:[]};
  assert.equal((await pricePromotionGroups([group],[offer],now))[0].totalEstimatedAmount,'100.00');
  assert.equal((await pricePromotionGroups([group],[offer],now,offer.id))[0].totalEstimatedAmount,'80.00');
  const auto={...offer,id:randomUUID(),autoApply:true,value:D(30)};
  assert.equal((await pricePromotionGroups([group],[offer,auto],now,offer.id))[0].totalEstimatedAmount,'70.00');
  for(const patch of [{active:false},{deletedAt:now},{businessId:randomUUID()},{branchId:randomUUID()},{endsAt:now},{targetMode:'SELECTED'}])assert.equal((await pricePromotionGroups([group],[{...offer,...patch}],now,offer.id))[0].totalEstimatedAmount,'100.00');
});

test('code lookup validates tenant, branch, validity and purchased targets; no code keeps legacy lookup',async()=>{
  const {Prisma}=await import('../../dist/generated/prisma/client.js'),{applyBookingPromotions}=await import('../../dist/promotions/booking-promotion-prices.js'),{priceStandaloneUnits}=await import('../../dist/bookings/booking-pricing.js');
  const D=v=>new Prisma.Decimal(v),branch={id:randomUUID(),businessId:randomUUID()},serviceId=randomUUID(),now=new Date(),units=[{selectionOrder:0,unitOrdinal:0,serviceId,variantId:null,requestedStaffId:null,serviceName:'Hair',variantName:null,categoryId:randomUUID(),categoryName:'Hair',durationMinutes:30,basePrice:D(100)}];
  let found=null,lookups=0;
  const tx={promotion:{findMany:async()=>[],findFirst:async({where})=>{lookups++;assert.equal(where.businessId,branch.businessId);assert.equal(where.code,'GLOW20');assert.equal(where.active,true);assert.equal(where.deletedAt,null);assert.equal(where.endsAt.gt,now);assert.deepEqual(where.OR,[{branchId:null},{branchId:branch.id}]);return found;}}};
  const apply=code=>applyBookingPromotions(tx,branch,units,priceStandaloneUnits(units),now,code);
  assert.equal((await apply()).totalEstimatedAmount,'100.00');assert.equal(lookups,0);
  await assert.rejects(apply('glow20'),e=>e.getResponse().code==='PROMOTION_CODE_INVALID');
  found={id:randomUUID(),name:'Manual',businessId:branch.businessId,branchId:branch.id,type:'PERCENT',value:D(20),startsAt:new Date(+now-1000),endsAt:new Date(+now+60000),active:true,autoApply:false,deletedAt:null,targetMode:'SELECTED',promotion_service_promotion:[],promotion_combo_promotion:[]};
  await assert.rejects(apply('GLOW20'),e=>e.getResponse().code==='PROMOTION_CODE_INVALID');
  found.promotion_service_promotion=[{serviceId}];assert.equal((await apply('GLOW20')).totalEstimatedAmount,'80.00');
});

test('code canonicalization participates in booking and recurring idempotency without changing omitted payloads',async()=>{
  const {bookingCommandIdentity}=await import('../../dist/bookings/booking-command.js'),{recurringCommandIdentity}=await import('../../dist/recurring/recurring-command.js'),{normalizePromotionCode}=await import('../../dist/promotions/promotion-code.js');
  const actor=randomUUID(),key='web-booking-fixture-12345',body={branchId:randomUUID(),selections:[{serviceId:randomUUID(),quantity:1}],startAt:'2026-11-01T09:00:00+07:00',contact:{name:'Test Customer',phone:'0901234567'}};
  const identity=b=>bookingCommandIdentity(actor,key,b);
  assert.equal(identity({...body,promotionCode:'glow20'}).requestFingerprint,identity({...body,promotionCode:'GLOW20'}).requestFingerprint);
  assert.notEqual(identity(body).requestFingerprint,identity({...body,promotionCode:'GLOW20'}).requestFingerprint);
  assert.notEqual(identity({...body,promotionCode:'GLOW20'}).requestFingerprint,identity({...body,promotionCode:'GLOW30'}).requestFingerprint);
  const {startAt,...rest}=body,recurring={...rest,frequency:'WEEKLY',startDate:'2026-11-01',preferredTime:'09:00',occurrenceCount:2,staffMode:'ANY_AVAILABLE'};
  assert.notEqual(recurringCommandIdentity(actor,key,recurring).requestFingerprint,recurringCommandIdentity(actor,key,{...recurring,promotionCode:'GLOW20'}).requestFingerprint);
  assert.equal(normalizePromotionCode(' glow20 '),'GLOW20');for(const invalid of [null,'','a','a b','<script>',1])assert.throws(()=>normalizePromotionCode(invalid));
});

test('safe API filter preserves code-specific feedback without exposing arbitrary error messages',async()=>{
  const {ApiErrorFilter}=await import('../../dist/common/api-error.filter.js'),{BadRequestException,ConflictException}=require('@nestjs/common');
  for(const [exception,code]of [[new BadRequestException({code:'PROMOTION_CODE_INVALID'}),'PROMOTION_CODE_INVALID'],[new ConflictException({code:'PROMOTION_CODE_EXISTS'}),'PROMOTION_CODE_EXISTS'],[new BadRequestException('private'),'BAD_REQUEST']]){
    let result;const response={getHeader(){},setHeader(){},status(){return{json(value){result=value;}};}};new ApiErrorFilter().catch(exception,{switchToHttp:()=>({getResponse:()=>response})});assert.equal(result.code,code);assert.ok(!JSON.stringify(result).includes('private'));
  }
});
