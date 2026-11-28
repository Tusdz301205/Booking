#!/usr/bin/env node
'use strict';
// DATA-OWNER-ADDON-V2. Importing this module never connects or writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes, scryptSync } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const original = require('./seed-customer-showcase.cjs'); // ID/content functions ONLY; never run original seed.
const ROOT = path.resolve(__dirname, '../..');
const DATABASE = original.DATABASE;
const SCOPE = 'beautybook-owner-showcase-addon-v2';
const ORIGINAL_AUDIT = '14991ece-9e2b-4cdb-a3b6-a0590ac15d05';
const SCHEMA_SHA = 'f2815ac65c615c547a0488113e7d8237b04da2c95b46dbc744f7340b9f89f7f7';
const LABEL = 'SYNTHETIC HISTORICAL FIXTURES / fictional DEVELOPMENT only; not API workflow or onboarding proof.';
const PROTECTED = ['defe88b9-13cb-425d-98ea-398a5741e40c', '92f7e55d-ebec-45cd-b4e0-fc272d26cd97', '08b4727f-eb69-44a6-99b2-3cc7498fb8df', '69231cc1-7e9b-4553-93de-915f3dca69da'];
const sha = value => createHash('sha256').update(value).digest('hex');
function canonical(value) {
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value.toNumber === 'function') return value.toString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
const digest = value => sha(JSON.stringify(canonical(value)));
function id(key) { const h = sha(SCOPE + ':' + key); return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`; }
function guard(env) {
  original.guard(env);
  assert.equal(env.NODE_ENV, 'development', 'Explicit development runtime required');
  assert.equal(env.OWNER_SHOWCASE_SCOPE, SCOPE, 'Explicit addon scope required');
  assert.equal(new URL(env.DATABASE_URL).hash, '', 'URL fragment forbidden');
}
function frozen() {
  const bytes = fs.readFileSync(path.join(ROOT, 'prisma/schema.prisma'));
  assert.equal(sha(bytes), SCHEMA_SHA, 'Frozen schema changed');
  assert.ok(fs.readFileSync(path.join(ROOT, 'docs/IMPLEMENTATION_CONTRACT.md')).equals(fs.readFileSync(path.join(ROOT, 'docs/beautybook-mvp48/IMPLEMENTATION_CONTRACT.md'))), 'Contract mirror differs');
}
function password(env, key) {
  const value = env[key]; assert.ok(typeof value === 'string' && value.length >= 14 && value.length <= 128, `${key} must contain 14–128 characters`);
  const salt = randomBytes(16).toString('hex');
  return `scrypt$32768$8$1$${salt}$${scryptSync(value, salt, 64, {N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex')}`;
}
function calendarMonth(date, ordinal) {
  const result=new Date(date), day=result.getUTCDate();
  result.setUTCDate(1); result.setUTCMonth(result.getUTCMonth()+ordinal);
  const last=new Date(Date.UTC(result.getUTCFullYear(),result.getUTCMonth()+1,0)).getUTCDate();
  result.setUTCDate(Math.min(day,last)); return result;
}
// Separate where/identity from display/state fields: occupied IDs are never adopted;
// a committed audit authorizes read-only replay, never restoration of human edits.
function plan({ anchor = '2026-10-20', asOf = anchor+'T03:00:00.000Z', roles = {}, districtId = original.id('district:Thủ Đức') } = {}) {
  assert.match(anchor, /^\d{4}-\d{2}-\d{2}$/);
  const base = new Date(anchor + 'T00:00:00Z'); assert.equal(base.toISOString().slice(0,10), anchor);
  const fixtureNow=new Date(asOf); assert.equal(fixtureNow.toISOString().slice(0,10),anchor,'asOf must be on anchor UTC day');
  const at = (days, minute = 600) => new Date(+base + days*86400000 + (minute-420)*60000);
  const salons = original.rows(base), salon = salons.find(s => s.key === 'nang-mong');
  const branchId = id('branch:thao-dien'), comboId = id('combo'), ops = [], assets = [], bookings = [];
  const add = (model, key, data, identity, where) => {
    const row = where ? data : {id:id(key), ...data};
    ops.push({model, where:where || {id:row.id}, data:row, identity:identity || Object.fromEntries(Object.entries(row).filter(([k]) => (k === 'id' || k === 'email' && model === 'user' || /Id$/.test(k)) && !(model==='bookingService' && k==='staffId')))});
    return row;
  };
  const customerNames=['Nguyễn Ngọc An','Trần Vân Chi','Lê Mai Phương','Phạm Thanh Trúc'];
  const customers = Array.from({length:4}, (_,i) => {
    const u = add('user', `customer:${i}`, {email:`addon-v2-customer-${i+1}@showcase.example.invalid`,fullName:customerNames[i],passwordHash:'ENV:CUSTOMER',isActive:true});
    const c = add('customerProfile', `customer-profile:${i}`, {userId:u.id});
    add('userRole', `customer-role:${i}`, {userId:u.id,roleId:roles.CUSTOMER || 'ROLE:CUSTOMER'});
    return {...c,userId:u.id,email:u.email,name:u.fullName};
  });
  const reception = add('user','reception',{email:'addon-v2-reception@showcase.example.invalid',fullName:'Đỗ Thanh Hà',passwordHash:'ENV:RECEPTIONIST',isActive:true});
  add('branch','branch:thao-dien',{businessId:salon.businessId,districtId,name:'Nắng Móng Studio · Thảo Điền',address:'Khu vực Thảo Điền, Thủ Đức, TP. Hồ Chí Minh',timezone:'Asia/Ho_Chi_Minh',status:'APPROVED',reviewNote:'Chi nhánh hư cấu dành riêng cho môi trường phát triển.'});
  add('userRole','reception-role',{userId:reception.id,roleId:roles.RECEPTIONIST || 'ROLE:RECEPTIONIST',businessId:salon.businessId,branchId});
  add('branchBookingPolicy','policy',{branchId,leadTimeMinutes:60,bookingHorizonDays:90,pendingHoldMinutes:15,cancellationHours:2,rescheduleHours:2,maxFutureBookings:12,maxPendingBookings:3,confirmationMode:'MANUAL'});
  for (let d=0;d<7;d++) add('branchWorkingHour',`hours:${d}`,{branchId,dayOfWeek:d,isOff:false,openMinute:540,closeMinute:1200});
  add('branchHoliday','closed',{branchId,date:new Date(+base+65*86400000),mode:'CLOSED',reason:'Nghỉ bảo trì cửa hàng'});
  add('branchHoliday','short',{branchId,date:new Date(+base+66*86400000),mode:'OVERRIDE',openMinute:540,closeMinute:780,reason:'Đóng cửa sớm để vệ sinh dụng cụ và sắp xếp cửa hàng'});
  const services = salon.services.map((s,i) => {
    const row = add('service',`service:${i}`,{branchId,categoryId:salon.categoryId,name:s.name,description:s.description,price:s.price,durationMinutes:s.durationMinutes,status:'ACTIVE',isBookable:true});
    add('serviceVariant',`variant:${i}`,{serviceId:row.id,code:'EXTENDED',name:'Chăm sóc kỹ hơn',price:s.price+80000,durationMinutes:s.durationMinutes+15,active:true});
    return row;
  });
  const staff = ['An Thư','Minh Hạ','Tường Vy'].map((name,i) => {
    const row = add('staffProfile',`staff:${i}`,{branchId,name,bio:['Yêu thích bảng màu tự nhiên, tư vấn dáng móng gọn và dễ chăm sóc hằng ngày.','Chú trọng bước chăm viền da và hoàn thiện bề mặt móng, trao đổi mẫu trước khi bắt đầu.','Thích thiết kế nét mảnh và điểm nhấn nhẹ, giúp khách chọn màu phù hợp sở thích.'][i],status:'ACTIVE',isBookable:true,publicVisible:true});
    for(let d=0;d<7;d++) add('staffWorkingHour',`staff:${i}:hours:${d}`,{staffId:row.id,dayOfWeek:d,isOff:false,startMinute:540,endMinute:1200});
    for(const s of services) add('staffService',null,{staffId:row.id,serviceId:s.id,active:true}, {staffId:row.id,serviceId:s.id}, {staffId_serviceId:{staffId:row.id,serviceId:s.id}});
    return row;
  });
  add('staffTimeOff','leave:full',{staffId:staff[0].id,startsAt:at(67,540),endsAt:at(67,1200),reason:'Nghỉ phép cá nhân',recordedById:salon.ownerUserId});
  add('staffTimeOff','leave:partial',{staffId:staff[1].id,startsAt:at(68,780),endsAt:at(68,900),reason:'Nghỉ đầu giờ chiều',recordedById:salon.ownerUserId});
  add('combo','combo',{branchId,name:'Nắng nhẹ Thảo Điền',description:'Sơn gel một màu kết hợp nail thạch trong, dành thời gian chọn màu và hoàn thiện từng lớp mỏng.',price:420000,active:true});
  services.slice(0,2).forEach((s,i) => add('comboService',null,{comboId,serviceId:s.id,quantity:1,sortOrder:i},{comboId,serviceId:s.id},{comboId_serviceId:{comboId,serviceId:s.id}}));
  const promoSpecs = [
    ['Toàn nhánh giảm 25 nghìn','ALL','FIXED',25000,-1,45,true,'all'],
    ['Toàn nhánh giảm 12%','ALL','PERCENT',12,-1,45,true,'all'],
    ['Sơn gel giảm 35 nghìn','SELECTED','FIXED',35000,-1,45,true,'service'],
    ['Combo giảm 18%','SELECTED','PERCENT',18,-1,45,true,'combo'],
    ['Dịch vụ và combo giảm 8%','SELECTED','PERCENT',8,-1,45,true,'both'],
    ['Ưu đãi sắp mở 15%','ALL','PERCENT',15,20,40,true,'all'],
    ['Ưu đãi đã hết hạn 20 nghìn','ALL','FIXED',20000,-20,-10,true,'all'],
    ['Ưu đãi tạm tắt 40 nghìn','SELECTED','FIXED',40000,-1,45,false,'service'],
  ];
  const promos = promoSpecs.map(([name,targetMode,type,value,start,end,active,target],i) => {
    const p = add('promotion',`promo:${i}`,{businessId:salon.businessId,branchId,name,targetMode,type,value,startsAt:at(start,0),endsAt:at(end,0),active,autoApply:true});
    if(['service','both'].includes(target)) add('promotionService',null,{promotionId:p.id,serviceId:services[0].id},{promotionId:p.id,serviceId:services[0].id},{promotionId_serviceId:{promotionId:p.id,serviceId:services[0].id}});
    if(['combo','both'].includes(target)) add('promotionCombo',null,{promotionId:p.id,comboId},{promotionId:p.id,comboId},{promotionId_comboId:{promotionId:p.id,comboId}});
    return p;
  });
  function booking(key, status, day, customerIndex, options={}) {
    const startAt=options.startAt || at(day), c=customers[customerIndex];
    const createdAt=new Date(Math.min(+fixtureNow-(status==='PENDING'?0:120000),+startAt-86400000));
    const units=options.multi ? [0,0,1] : options.combo ? [0,1] : [options.serviceIndex || 0];
    let cursor=+startAt;
    const items=units.map((n,i) => {
      const s=services[n], duration=s.durationMinutes+(options.variant?15:0), price=options.variant?s.price+80000:options.combo?(i===0?180000:240000):s.price;
      const start=new Date(cursor), end=new Date(cursor+duration*60000); cursor=+end;
      // This small fixed recipe uses whole VND and current quote-time validity.
      // Service-only offers do not apply to combo units; no promotion stacking.
      let promotion=null,discount=0;
      if(createdAt>=promos[0].startsAt && createdAt<promos[0].endsAt) {
        if(options.combo) {promotion=promos[3];discount=price*18/100;}
        else {
          const candidates=[{p:promos[0],d:Math.min(price,25000)},{p:promos[1],d:price*12/100},...(n===0?[{p:promos[2],d:Math.min(price,35000)}]:[])].sort((a,b)=>b.d-a.d || a.p.id.localeCompare(b.p.id));
          promotion=candidates[0].p;discount=candidates[0].d;
        }
      }
      assert.ok(Number.isInteger(discount));
      return {id:id(`${key}:item:${i}`),bookingId:id('booking:'+key),serviceId:s.id,staffId:staff[i%3].id,categorySnapshotId:salon.categoryId,selectionOrder:options.multi && i<2?0:options.multi?1:options.combo?i:0,unitOrdinal:options.multi && i===1?1:0,startAt:start,endAt:end,serviceNameSnapshot:s.name,categoryNameSnapshot:salon.category,durationSnapshot:duration,priceOriginalSnapshot:price,discountSnapshot:discount,priceFinalSnapshot:price-discount,...(options.variant?{variantId:id('variant:'+n),variantNameSnapshot:'Chăm sóc kỹ hơn'}:{}),...(options.combo?{comboId,comboNameSnapshot:'Nắng nhẹ Thảo Điền'}:{}),...(promotion?{promotionId:promotion.id,promotionNameSnapshot:promotion.name,promotionTypeSnapshot:promotion.type,promotionValueSnapshot:promotion.value}:{})};
    });
    const totalOriginalAmount=items.reduce((n,i)=>n+i.priceOriginalSnapshot,0),totalDiscountAmount=items.reduce((n,i)=>n+i.discountSnapshot,0);
    const localDay=new Date(+startAt+420*60000).toISOString().slice(0,10),codeDate=localDay.slice(8,10)+localDay.slice(5,7)+localDay.slice(2,4);
    const b=add('booking','booking:'+key,{bookingCode:'LH-'+codeDate+'-'+sha(SCOPE+':'+key).slice(0,6).toUpperCase(),branchId,customerId:c.id,startAt,endAt:new Date(cursor),status:'PENDING',pendingExpiresAt:new Date(+createdAt+15*60000),totalOriginalAmount,totalDiscountAmount,totalEstimatedAmount:totalOriginalAmount-totalDiscountAmount,note:['Mình thích tông nude nhẹ, móng ngắn gọn.','Nhờ tư vấn màu phù hợp đi làm.','Mình muốn giữ dáng móng tự nhiên.','Ưu tiên lớp sơn mỏng và ít họa tiết.'][customerIndex],createdAt,...(options.combo?{comboId}:{}),...(options.planId?{recurringPlanId:options.planId,occurrenceOrdinal:options.ordinal}:{})});
    for(const item of items) add('bookingService','unused',item);
    add('bookingContact',`${key}:contact`,{bookingId:b.id,name:c.name,phone:'0000000000',email:c.email});
    add('bookingStatusHistory',`${key}:history:PENDING`,{bookingId:b.id,toStatus:'PENDING',actorId:c.userId,reason:'Đã gửi yêu cầu đặt lịch',occurredAt:createdAt});
    const chain={PENDING:[],CONFIRMED:['CONFIRMED'],CHECKED_IN:['CONFIRMED','CHECKED_IN'],COMPLETED:['CONFIRMED','CHECKED_IN','COMPLETED'],CANCELLED:['CANCELLED'],REJECTED:['REJECTED'],EXPIRED:['EXPIRED'],NO_SHOW:['CONFIRMED','NO_SHOW']}[status];
    assert.ok(chain); let prior='PENDING';
    chain.forEach((next,i) => {
      ops.push({update:true,model:'booking',where:{id:b.id},data:{status:next,pendingExpiresAt:null,version:{increment:1}}});
      add('bookingStatusHistory',`${key}:history:${next}`,{bookingId:b.id,fromStatus:prior,toStatus:next,actorId:salon.ownerUserId,reason:{CONFIRMED:'Salon đã xác nhận lịch hẹn',CHECKED_IN:'Khách đã đến cửa hàng',COMPLETED:'Đã hoàn tất lịch hẹn',CANCELLED:'Khách thay đổi kế hoạch',REJECTED:'Salon chưa thể nhận lịch vào thời gian này',NO_SHOW:'Khách chưa đến sau thời gian chờ',EXPIRED:'Hết thời gian giữ chỗ'}[next],occurredAt:new Date(next==='COMPLETED'?cursor:next==='CHECKED_IN'?+startAt:next==='NO_SHOW'?cursor+900000:+createdAt+(next==='EXPIRED'?15:1)*60000)}); prior=next;
    });
    bookings.push({id:b.id,status,startAt,endAt:new Date(cursor),items,customerId:c.id});
    add('notification',`${key}:notification`,{userId:c.userId,bookingId:b.id,type:'DEVELOPMENT_FIXTURE',title:{PENDING:'Đang chờ salon xác nhận',CONFIRMED:'Lịch hẹn đã được xác nhận',CHECKED_IN:'Đã ghi nhận bạn đến salon',COMPLETED:'Cảm ơn bạn đã ghé Nắng Móng',CANCELLED:'Lịch hẹn đã được hủy',REJECTED:'Salon chưa thể nhận lịch hẹn',NO_SHOW:'Bạn đã lỡ lịch hẹn',EXPIRED:'Lịch hẹn đã hết thời gian giữ chỗ'}[status],body:'Nắng Móng Studio · Thảo Điền. Bạn có thể xem thông tin trong chi tiết lịch hẹn.',dedupeKey:SCOPE+':'+key,readAt:customerIndex%2?fixtureNow:null});
    return {b,c,items};
  }
  const localNow=new Date(+fixtureNow+420*60000), minuteNow=localNow.getUTCHours()*60+localNow.getUTCMinutes();
  const checkInDay=new Date(localNow.toISOString().slice(0,10)+'T00:00:00Z');
  if(minuteNow<540) checkInDay.setUTCDate(checkInDay.getUTCDate()-1);
  const checkInMinute=minuteNow<540?1140:Math.min(1140,Math.max(540,minuteNow-10));
  const checkedInStart=new Date(+checkInDay+(checkInMinute-420)*60000);
  ['PENDING','CONFIRMED','CHECKED_IN','COMPLETED','CANCELLED','REJECTED','NO_SHOW','EXPIRED'].forEach((status,i) => booking(`state:${status}`,status,i<2?i+2:status==='CANCELLED'?4:-(i+1),i%4,{multi:status==='COMPLETED',...(status==='CHECKED_IN'?{startAt:checkedInStart}:{})}));
  booking('variant','CONFIRMED',16,3,{variant:true,serviceIndex:2});
  booking('combo','CONFIRMED',17,3,{combo:true});
  ['PENDING','APPROVED','REJECTED'].forEach((status,i) => {
    const {b,c,items}=booking(`change:${status}`,'CONFIRMED',8+i,i);
    const proposedStartAt=at(12+i),proposedEndAt=new Date(+proposedStartAt+services[0].durationMinutes*60000);
    const requestId=id(`request:${status}`);
    add('appointmentChangeRequest',`request:${status}`,{bookingId:b.id,requestedById:c.userId,requestType:'RESCHEDULE',proposedStartAt,proposedEndAt,proposedStaffId:staff[0].id,reason:['Mình có việc gia đình, nhờ salon chuyển giúp sang ngày mới.','Lịch làm việc của mình thay đổi, mình muốn hẹn sang ngày khác.','Mình cần sắp xếp lại thời gian di chuyển, nhờ salon kiểm tra lịch mới.'][i],status:'PENDING',createdAt:new Date(+fixtureNow-30000),expiresAt:new Date(+fixtureNow+86400000),keyHash:sha(SCOPE+':request:'+status),requestFingerprint:digest({scope:SCOPE,status,booking:b.id})});
    const recipients=status==='PENDING'?[c.userId,salon.ownerUserId,reception.id]:[c.userId];
    for(const recipient of recipients) add('notification',`request:${status}:notification:${recipient}`,{userId:recipient,bookingId:b.id,changeRequestId:requestId,type:'DEVELOPMENT_FIXTURE',title:{PENDING:'Có yêu cầu đổi lịch đang chờ',APPROVED:'Yêu cầu đổi lịch đã được duyệt',REJECTED:'Salon chưa thể đổi sang lịch mới'}[status],body:'Mở chi tiết yêu cầu để xem thời gian đề xuất và phản hồi của salon.',dedupeKey:SCOPE+':request:'+status+':'+recipient});
    if(status!=='PENDING') {
      if(status==='APPROVED') {
        ops.push({update:true,model:'booking',where:{id:b.id},data:{startAt:proposedStartAt,endAt:proposedEndAt,version:{increment:1}}});
        ops.push({update:true,model:'bookingService',where:{id:items[0].id},data:{startAt:proposedStartAt,endAt:proposedEndAt}});
      }
      ops.push({update:true,model:'appointmentChangeRequest',where:{id:id(`request:${status}`)},data:{status,reviewedAt:fixtureNow,reviewedById:salon.ownerUserId,reviewNote:status==='APPROVED'?'Salon đã sắp xếp lịch mới theo đề xuất của bạn.':'Khung giờ đề xuất chưa phù hợp, bạn vui lòng chọn thời gian khác.',version:1}});
    }
  });
  ['WEEKLY','BIWEEKLY','MONTHLY'].forEach((frequency,i) => {
    const day=21+i, c=customers[i], p=add('recurringBookingPlan',`plan:${frequency}`,{customerId:c.id,branchId,frequency,staffMode:'SAME_STAFF',staffId:staff[0].id,anchorDate:new Date(+base+day*86400000),preferredMinute:600,timezone:'Asia/Ho_Chi_Minh',occurrenceCount:2,status:'CREATING',policyVersion:1,resultVersion:1,commandActorId:c.userId,keyHash:sha(SCOPE+frequency),requestFingerprint:digest({scope:SCOPE,frequency})});
    for(let ordinal=0;ordinal<2;ordinal++) {
      let start=new Date(+base+day*86400000);
      if(frequency==='MONTHLY') start=calendarMonth(start,ordinal); else start.setUTCDate(start.getUTCDate()+ordinal*(frequency==='WEEKLY'?7:14));
      booking(`recurring:${frequency}:${ordinal}`,'CONFIRMED',0,i,{startAt:new Date(+start+3*3600000),planId:p.id,ordinal});
    }
    ops.push({update:true,model:'recurringBookingPlan',where:{id:p.id},data:{status:'ACTIVE'}});
  });
  customers.forEach(c => services.slice(0,2).forEach(s => add('customerSavedService',null,{customerId:c.id,serviceId:s.id},{customerId:c.id,serviceId:s.id},{customerId_serviceId:{customerId:c.id,serviceId:s.id}})));
  // New byte identities avoid touching any existing media row via link triggers.
  for(const s of salons) {
    const asset=path.join(ROOT,'../web/public/images/beautybook/categories',s.art+'-editorial-960.webp');
    const bytes=fs.readFileSync(asset),mediaId=id('illustration:'+s.key),storageKey=id('illustration-bytes:'+s.key)+'.bin';
    assets.push({asset,storageKey,sha256:sha(bytes),sizeBytes:bytes.length,label:'Editorial illustration; never customer result or staff portrait'});
    add('mediaFile','illustration:'+s.key,{businessId:s.businessId,uploaderId:s.ownerUserId,purpose:'PROMOTIONAL',visibility:'PUBLIC',storageKey,mimeType:'image/webp',sizeBytes:bytes.length,sha256:sha(bytes)});
    add('businessImage','business-image:'+s.key,{businessId:s.businessId,mediaId,active:true,sortOrder:100});
    for(const member of s.staff) add('staffImage','staff-image:'+member.id,{staffId:member.id,mediaId,active:true,sortOrder:100});
    if(s.key==='nang-mong') {
      add('branchImage','branch-image',{branchId,mediaId,active:true,sortOrder:0});
      for(const member of staff) add('staffImage','staff-image:'+member.id,{staffId:member.id,mediaId,active:true,sortOrder:0});
      for(const service of services) add('serviceImage','service-image:'+service.id,{serviceId:service.id,mediaId,imageType:'PROMOTIONAL',visibility:'PUBLIC',sortOrder:0});
      add('comboImage','combo-image',{comboId,mediaId,active:true,sortOrder:0});
    }
  }
  const activations=salons.filter(s=>s.key!=='nang-mong').map(s=>({id:s.ownerUserId,email:s.key+'@showcase.example.invalid',fullName:'Điều phối '+s.name,ownerId:s.ownerId,businessId:s.businessId,key:s.key}));
  for(const a of activations) add('userRole','owner-role:'+a.key,{userId:a.id,roleId:roles.BUSINESS_OWNER || 'ROLE:BUSINESS_OWNER',businessId:a.businessId});
  const counts={}; for(const op of ops.filter(o=>!o.update)) counts[op.model]=(counts[op.model]||0)+1;
  return {scope:SCOPE,anchor,asOf:fixtureNow.toISOString(),label:LABEL,branchId,ops,assets,activations,counts,bookings,missing:['Legal documents/approval proofs/consents/result photos intentionally absent','No new reviews (original 64 retained)','No violation events/restriction policies; NO_SHOW is a labeled state fixture only','No workflow/API/concurrency acceptance proof; PostgreSQL apply and repeat rehearsal await root']};
}

function identityCheck(row, identity, context) {
  assert.ok(row, `Missing ${context}; refusing repair`);
  for(const [key,value] of Object.entries(identity)) assert.deepEqual(canonical(row[key]),canonical(value),`Ownership collision ${context}.${key}`);
}
const PROTECT_MODELS=['booking','bookingService','bookingContact','bookingStatusHistory','appointmentChangeRequest','user','userRole','userSession','promotion','promotionService','promotionCombo'];
async function snapshot(tx) {
  const result={};
  for(const model of PROTECT_MODELS) result[model]=await tx[model].findMany();
  return result;
}
async function assertProtected(tx, before, activations, apply) {
  const allowed=new Set(apply?activations.map(a=>a.id):[]), current=await snapshot(tx);
  for(const model of PROTECT_MODELS) {
    const key=row=>model==='promotionService'?row.promotionId+':'+row.serviceId:model==='promotionCombo'?row.promotionId+':'+row.comboId:row.id;
    const map=new Map(current[model].map(r=>[key(r),r]));
    for(const prior of before[model]) {
      const after=map.get(key(prior)); assert.ok(after,`Protected ${model} disappeared`);
      if(model==='user' && allowed.has(prior.id)) {
        const strip=({passwordHash,isActive,updatedAt,...rest})=>rest;
        assert.deepEqual(strip(after),strip(prior),'Owner activation changed unrelated fields');
        assert.equal(after.isActive,true); assert.match(after.passwordHash,/^scrypt\$32768\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
      } else assert.deepEqual(after,prior,`Protected ${model} changed; rollback`);
    }
  }
  return Object.fromEntries(Object.entries(before).map(([k,v])=>[k,{count:v.length,sha256:digest(v.map(r=>canonical(r)).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))}]));
}
async function baseline(tx, receipt, p) {
  assert.equal(receipt.scope,original.SCOPE); assert.equal(receipt.database,DATABASE); assert.equal(receipt.mode,'APPLY');
  const audit=await tx.auditLog.findUnique({where:{id:ORIGINAL_AUDIT}});
  identityCheck(audit,{action:'DEVELOPMENT_SHOWCASE_SEED',entityId:original.SCOPE},'original seed audit');
  assert.equal(audit.metadata.scope,original.SCOPE);
  for(const s of original.rows()) {
    const captured=receipt.salons.find(r=>r.businessId===s.businessId); assert.ok(captured,'Missing original receipt salon');
    assert.deepEqual(captured.serviceIds,s.services.map(v=>v.id));
    assert.ok(audit.metadata.salons.some(r=>r.businessId===s.businessId && r.branchId===s.branchId),'Audit/receipt mismatch');
    identityCheck(await tx.business.findUnique({where:{id:s.businessId}}),{id:s.businessId,ownerId:s.ownerId,slug:'showcase-'+s.key},'original business');
    identityCheck(await tx.branch.findUnique({where:{id:s.branchId}}),{id:s.branchId,businessId:s.businessId},'original branch');
    identityCheck(await tx.businessOwnerProfile.findUnique({where:{id:s.ownerId}}),{userId:s.ownerUserId},'original owner profile');
    identityCheck(await tx.user.findUnique({where:{id:s.ownerUserId}}),{email:s.key+'@showcase.example.invalid'},'original owner');
    identityCheck(await tx.serviceCategory.findUnique({where:{id:s.categoryId}}),{businessId:s.businessId},'original category');
    for(const v of s.services) identityCheck(await tx.service.findUnique({where:{id:v.id}}),{branchId:s.branchId,categoryId:s.categoryId},'original service');
    for(const v of s.staff) identityCheck(await tx.staffProfile.findUnique({where:{id:v.id}}),{branchId:s.branchId},'original staff');
  }
  const district=await tx.district.findUnique({where:{id:original.id('district:Thủ Đức')}});
  identityCheck(district,{name:'Thủ Đức'},'existing district');
  const province=await tx.province.findUnique({where:{id:district.provinceId}}); assert.equal(province.code,'HCM');
  assert.equal(p.branchId,id('branch:thao-dien'));
}
function reviewHash(p) {
  return digest({toolSha256:sha(fs.readFileSync(__filename)),schemaSha256:SCHEMA_SHA,scope:SCOPE,anchor:p.anchor,asOf:p.asOf,ops:p.ops,activations:p.activations,assets:p.assets.map(({asset,...v})=>v)});
}
async function run(db,{apply=false,env=process.env,anchor='2026-10-20',asOf=anchor+'T03:00:00.000Z',receipt,storageRoot}={}) {
  guard(env); frozen();
  assert.equal(typeof apply,'boolean');
  receipt ||= JSON.parse(fs.readFileSync(path.join(ROOT,'.local/mvp48/showcase-apply.json'),'utf8').replace(/^\uFEFF/,''));
  return db.$transaction(async tx=>{
    if(!apply) await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const connected=await tx.$queryRawUnsafe('SELECT current_database() AS database');
    assert.equal(connected[0].database,DATABASE,'Connected database differs');
    if(apply) await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(640482021)::text');
    const roles={}; for(const code of ['CUSTOMER','BUSINESS_OWNER','RECEPTIONIST']) { const r=await tx.role.findUnique({where:{code}}); assert.ok(r,'Missing role '+code); roles[code]=r.id; }
    const p=plan({anchor,asOf,roles}), hash=reviewHash(p), before=await snapshot(tx);
    assert.ok(!before.promotion.some(v=>v.businessId===original.id('nang-mong:business') && v.branchId===null && v.active && v.autoApply && !v.deletedAt && +v.startsAt<=+new Date(asOf) && +v.endsAt>+new Date(asOf)), 'Existing business-wide promotion needs root price review');
    await baseline(tx,receipt,p);
    const journal=await tx.auditLog.findUnique({where:{id:id('receipt')}});
    const report={mode:apply?'APPLY':'DRY_RUN',scope:SCOPE,database:DATABASE,anchor,asOf:p.asOf,reviewHash:hash,counts:p.counts,activateOwners:7,missing:p.missing,protectedIds:PROTECTED,accounts:p.ops.filter(o=>o.model==='user').map(o=>({id:o.data.id,email:o.data.email})),ownerAccounts:p.activations.map(a=>({id:a.id,email:a.email})),illustrationLabel:p.assets[0].label};
    if(journal) {
      identityCheck(journal,{action:'DEVELOPMENT_OWNER_SHOWCASE_ADDON',entityId:SCOPE},'addon journal');
      assert.equal(journal.metadata.reviewHash,hash,'Different reviewed plan; new scope/review required');
      const expected=p.ops.filter(o=>!o.update).map(o=>({model:o.model,where:o.where,identity:o.identity})).concat(p.activations.map(a=>({model:'user',where:{id:a.id},identity:{id:a.id,email:a.email}})));
      assert.deepEqual(journal.metadata.rows.map(({model,where,identity})=>({model,where,identity})),expected,'Incomplete or different ownership journal');
      const drift=[];
      for(const entry of journal.metadata.rows) {
        const row=await tx[entry.model].findUnique({where:entry.where}); identityCheck(row,entry.identity,entry.model);
        if(digest(row)!==entry.sha256) drift.push({model:entry.model,where:entry.where});
      }
      report.replay=true; report.preservedHumanMutations=drift; report.writes=0;
      report.mediaStorageVerified=false;
      if(storageRoot) {
        assert.ok(path.isAbsolute(storageRoot));
        for(const asset of p.assets) assert.equal(sha(fs.readFileSync(path.join(storageRoot,asset.storageKey))),asset.sha256,'Missing/changed addon media; refusing repair');
        report.mediaStorageVerified=true;
      }
      report.protected=await assertProtected(tx,before,[],false); return report;
    }
    for(const op of p.ops.filter(o=>!o.update)) assert.equal(await tx[op.model].findUnique({where:op.where}),null,`Occupied ${op.model}; no addon journal, refusing adoption`);
    for(const a of p.activations) {
      const u=await tx.user.findUnique({where:{id:a.id}});
      identityCheck(u,{email:a.email,fullName:a.fullName,passwordHash:'SYNTHETIC-NO-LOGIN',isActive:false,deletedAt:null},'owner activation');
      for(const model of ['userRole','userSession','customerProfile','accountToken']) assert.equal(await tx[model].count({where:{userId:a.id}}),0,`Owner has ${model}; root review required`);
    }
    report.replay=false;
    if(!apply) { report.writes=0; report.protected=await assertProtected(tx,before,[],false); return report; }
    assert.equal(env.OWNER_SHOWCASE_REVIEW_HASH,hash,'Root must approve exact dry-run hash');
    assert.match(env.OWNER_SHOWCASE_BACKUP_SHA256||'',/^[a-fA-F0-9]{64}$/,'Root backup SHA256 acknowledgement required');
    // Pending holds/check-in state need fresh fixture construction, not an old plan applied months later.
    assert.ok(Date.now()>=+new Date(p.asOf) && Date.now()-+new Date(p.asOf)<5*60000,'asOf must be within preceding five minutes for first apply; refresh dry-run/review');
    assert.ok(storageRoot && path.isAbsolute(storageRoot),'Explicit media storage root required');
    const hashes={CUSTOMER:password(env,'OWNER_SHOWCASE_CUSTOMER_PASSWORD'),RECEPTIONIST:password(env,'OWNER_SHOWCASE_RECEPTIONIST_PASSWORD'),OWNER:password(env,'OWNER_SHOWCASE_OWNER_PASSWORD')};
    // Byte staging can leave harmless unlinked files on rollback; immutable .bin keys only.
    fs.mkdirSync(storageRoot,{recursive:true});
    for(const asset of p.assets) {
      const bytes=fs.readFileSync(asset.asset); assert.equal(sha(bytes),asset.sha256);
      const target=path.join(storageRoot,asset.storageKey);
      if(fs.existsSync(target)) assert.equal(sha(fs.readFileSync(target)),asset.sha256,'Media collision');
      else fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600});
    }
    for(const a of p.activations) await tx.user.update({where:{id:a.id},data:{passwordHash:hashes.OWNER,isActive:true}});
    for(const op of p.ops) {
      const data={...op.data}; if(op.model==='user') data.passwordHash=hashes[data.passwordHash.slice(4)];
      if(op.update) await tx[op.model].update({where:op.where,data}); else await tx[op.model].create({data});
    }
    await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');
    const protectedSummary=await assertProtected(tx,before,p.activations,true), rows=[];
    for(const op of p.ops.filter(o=>!o.update)) { const row=await tx[op.model].findUnique({where:op.where}); identityCheck(row,op.identity,op.model); rows.push({model:op.model,where:op.where,identity:op.identity,sha256:digest(row)}); }
    for(const a of p.activations) { const row=await tx.user.findUnique({where:{id:a.id}}); rows.push({model:'user',where:{id:a.id},identity:{id:a.id,email:a.email},sha256:digest(row)}); }
    await tx.auditLog.create({data:{id:id('receipt'),action:'DEVELOPMENT_OWNER_SHOWCASE_ADDON',entityType:'DevelopmentFixture',entityId:SCOPE,metadata:{scope:SCOPE,label:LABEL,reviewHash:hash,backupSha256:env.OWNER_SHOWCASE_BACKUP_SHA256,anchor,asOf:p.asOf,counts:p.counts,rows,protected:protectedSummary}}});
    report.protected=protectedSummary; report.writes=p.ops.length+p.activations.length+1;
    return report;
  },{isolationLevel:'Serializable',timeout:180000,maxWait:10000});
}
async function main() {
  const flags=process.argv.slice(2); assert.ok(flags.every(x=>['--apply','--dry-run','--plan'].includes(x)) && flags.length<=1,'Choose --plan, --dry-run (default), or --apply');
  const anchor=process.env.OWNER_SHOWCASE_ANCHOR || '2026-10-20';
  const asOf=process.env.OWNER_SHOWCASE_AS_OF || anchor+'T03:00:00.000Z';
  if(flags.includes('--plan')) { frozen(); const p=plan({anchor}); console.log(JSON.stringify({scope:SCOPE,anchor,counts:p.counts,activateOwners:7,missing:p.missing},null,2)); return; }
  guard(process.env);
  const stage=process.env.SHOWCASE_API_STAGE; assert.ok(stage && path.isAbsolute(stage),'Explicit compiled NEW preview stage required');
  const {PrismaService}=await import(pathToFileURL(path.join(stage,'dist/prisma/prisma.service.js')).href);
  const provider=new PrismaService();
  try { console.log(JSON.stringify(await run(provider.client,{apply:flags.includes('--apply'),anchor,asOf,storageRoot:process.env.SHOWCASE_MEDIA_ROOT}),null,2)); }
  finally { await provider.onModuleDestroy(); }
}
module.exports={plan,run,id,guard,canonical,digest,reviewHash,identityCheck,calendarMonth,DATABASE,SCOPE,LABEL,PROTECTED,ORIGINAL_AUDIT,SCHEMA_SHA};
if(require.main===module) main().catch(()=>{console.error('Owner showcase refused or failed; no success receipt. Inspect privately; credentials and DB errors are not printed.');process.exitCode=1;});
