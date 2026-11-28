const {chromium,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const base=process.env.HOURS_TEST_URL||'http://127.0.0.1:5187';
const businessId=randomUUID(),userId=randomUUID(),sessionId=randomUUID(),staffId=randomUUID(),serviceId=randomUUID(),categoryId=randomUUID(),planId=randomUUID();
const branches=[{id:randomUUID(),businessId,name:'Beauty Studio · Quận 1',address:'18 Nguyễn Huệ',status:'APPROVED',timezone:'Asia/Ho_Chi_Minh'},{id:randomUUID(),businessId,name:'Beauty Studio · Tân Phú',address:'24 Lũy Bán Bích',status:'APPROVED',timezone:'Asia/Ho_Chi_Minh'}];
const policy={leadTimeMinutes:60,bookingHorizonDays:90,pendingHoldMinutes:15,cancellationHours:2,rescheduleHours:1,earlyCheckInMinutes:30,noShowGraceMinutes:15,defaultBufferMinutes:0,confirmationMode:'MANUAL',maxFutureBookings:12,maxPendingBookings:3};
const saved=new Map(),writes=[],hoursReads=[],errors=[];let saveGate=null;
const plan={id:planId,status:'ACTIVE',frequency:'WEEKLY',staffMode:'ANY_AVAILABLE',timezone:'Asia/Ho_Chi_Minh',branch:branches[0],occurrenceCount:2,occurrences:[0,1].map(ordinal=>({ordinal,bookingId:randomUUID(),bookingCode:'BB-TEST-'+ordinal,status:'CONFIRMED',version:1,startAt:`2050-01-${ordinal===0?'03':'10'}T02:00:00.000Z`,endAt:`2050-01-${ordinal===0?'03':'10'}T02:30:00.000Z`}))};
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true}),out=path.resolve(__dirname,'../.local/hours-recurring');fs.mkdirSync(out,{recursive:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/api/v1/**',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname.replace('/api/v1',''),method=req.method();let result,status=200;
   if(p==='/auth/refresh')result={accessToken:'test-only',sessionId};
   else if(p==='/auth/context')result={sessionId,workspace:'SALON',user:{id:userId,fullName:'Chủ doanh nghiệp'},scopes:[{role:'BUSINESS_OWNER',businessId,branchId:null}]};
   else if(p==='/business/mine')result={items:[{id:businessId,name:'Beauty Studio',status:'APPROVED'}],total:1,page:1,limit:20};
   else if(p===`/business/${businessId}`)result={id:businessId,name:'Beauty Studio',status:'APPROVED'};
   else if(p==='/notifications/unread-count')result={unreadCount:0};
   else if(p===`/branches/business/${businessId}/manage`)result={items:branches,total:2,page:1,limit:100};
   else if(branches.some(b=>p===`/branches/${b.id}/manage`))result=branches.find(b=>p.includes(b.id));
   else if(p.endsWith('/working-hours/manage')){hoursReads.push(p);result=saved.get(p.split('/')[2])||{configured:false,days:[]};}
   else if(p.endsWith('/working-hours')&&method==='PUT'){writes.push(req.postDataJSON());if(saveGate)await saveGate;const days=req.postDataJSON().days;result={configured:true,days,conflictCount:0,conflicts:[],existingBookingsPreserved:true};saved.set(p.split('/')[2],result);}
   else if(p.endsWith('/holidays/manage'))result={items:[],total:0,truncated:false};
   else if(p.endsWith('/booking-policy/manage'))result={configured:false,policy};
   else{status=501;result={message:'Unexpected test request: '+p};}
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(`${base}/salon/hours?businessId=${businessId}`);
  await expect(page.getByRole('heading',{name:'Chọn chi nhánh để xem và quản lý'})).toBeVisible();expect(hoursReads).toHaveLength(0);
  await expect(page.getByRole('link',{name:'Giờ hoạt động',exact:true})).toBeVisible();
  const picker=page.getByRole('combobox',{name:'Chọn chi nhánh quản lý'});await picker.click();await page.getByRole('option',{name:branches[0].name,exact:true}).click();
  await expect(page.getByRole('heading',{name:'Lịch mở cửa hàng tuần'})).toBeVisible();
  await page.getByRole('button',{name:'Thứ 2 – Thứ 6',exact:true}).click();await expect(page.getByRole('checkbox',{name:'Mở cửa Thứ hai',exact:true})).toBeChecked();await expect(page.getByRole('checkbox',{name:'Mở cửa Chủ nhật',exact:true})).not.toBeChecked();
  await page.getByLabel('Giờ mở Thứ hai',{exact:true}).fill('10:00');
  await page.getByRole('button',{name:'Ngày nghỉ & giờ đặc biệt',exact:true}).click();await expect(page.getByRole('heading',{name:'Ngày nghỉ / giờ đặc biệt'})).toBeVisible();
  await page.getByRole('button',{name:'Lịch hoạt động',exact:true}).click();await expect(page.getByLabel('Giờ mở Thứ hai',{exact:true})).toHaveValue('10:00');
  let release;saveGate=new Promise(resolve=>release=resolve);await page.getByRole('button',{name:'Lưu giờ hoạt động',exact:true}).click();await expect(picker).toBeDisabled();release();saveGate=null;
  await expect(page.getByRole('button',{name:'Lưu giờ hoạt động',exact:true})).toBeEnabled();expect(writes).toHaveLength(1);expect(writes[0].days).toHaveLength(7);expect(writes[0].days.find(d=>d.dayOfWeek===1).openTime).toBe('10:00');expect(writes[0].days.find(d=>d.dayOfWeek===0)).toEqual({dayOfWeek:0,isOff:true});
  await page.screenshot({path:path.join(out,'hours-desktop.png'),fullPage:true});
  await picker.scrollIntoViewIfNeeded();await page.waitForTimeout(150);await picker.click();await page.getByRole('option',{name:branches[1].name,exact:true}).click();await expect(page.getByRole('checkbox',{name:'Mở cửa Thứ hai',exact:true})).not.toBeChecked();
  await picker.click();await page.getByRole('option',{name:branches[0].name,exact:true}).click();await expect(page.getByLabel('Giờ mở Thứ hai',{exact:true})).toHaveValue('10:00');
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:path.join(out,'hours-mobile.png'),fullPage:true});
  await context.close();

  const customer=await browser.newContext({viewport:{width:1440,height:1000}}),cp=await customer.newPage();cp.setDefaultTimeout(10000);cp.on('pageerror',e=>errors.push(e.message));let createGate=null,previewCalls=0;const actions=[];
  const {recurringCalendar}=await import('../src/utils/customerBooking/recurringCalendar.js');
  await customer.route('**/api/v1/**',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname.replace('/api/v1',''),method=req.method();let result,status=200;
   const envelope=items=>({items,total:items.length,page:Number(url.searchParams.get('page')||1),limit:Number(url.searchParams.get('limit')||20)});
   if(p==='/auth/refresh')result={accessToken:'customer-test-only',sessionId};
   else if(p==='/auth/context')result={sessionId,workspace:'CUSTOMER',user:{id:userId,email:'test@example.invalid',fullName:'Khách thử nghiệm'},scopes:[{role:'CUSTOMER',businessId:null,branchId:null}]};
   else if(p==='/notifications/unread-count')result={unreadCount:0};
   else if(p==='/recurring/mine')result=envelope([plan]);
   else if(p==='/recurring/'+planId&&method==='DELETE'){actions.push(req.postDataJSON());plan.status='CANCELLED';result={id:planId,status:'CANCELLED',occurrenceCount:2,generatedBookingsUnchanged:true,uncreatedOccurrences:0};}
   else if(p.startsWith('/recurring/'+planId+'/occurrences/')&&method==='DELETE'){const row=plan.occurrences.find(b=>p.endsWith(b.bookingId));actions.push(req.postDataJSON());row.status='CANCELLED';row.version++;result={id:row.bookingId,status:row.status,version:row.version};}
   else if(p==='/recurring/'+planId)result=plan;
   else if(p===`/services/${serviceId}`)result={id:serviceId,branchId:branches[0].id,name:'Chăm sóc tóc',price:'150000.00',durationMinutes:30};
   else if(p===`/branches/${branches[0].id}`)result=branches[0];
   else if(p===`/services/${serviceId}/variants`||p==='/staff')result=envelope([]);
   else if(p==='/recurring/preview'){
    previewCalls++;const input=req.postDataJSON(),calendar=recurringCalendar(inputCalendar(input)),now=new Date().toISOString();
    const item={selectionOrder:0,unitOrdinal:0,serviceId,variantId:null,categorySnapshotId:categoryId,categoryNameSnapshot:'Tóc',serviceNameSnapshot:'Chăm sóc tóc',variantNameSnapshot:null,durationSnapshot:30,priceOriginalSnapshot:'150000.00',discountSnapshot:'0.00',priceFinalSnapshot:'150000.00'};
    result={branchId:branches[0].id,timezone:'Asia/Ho_Chi_Minh',frequency:input.frequency,staffMode:input.staffMode,occurrenceCount:input.occurrenceCount,serverNow:now,customerPolicy:{businessId,windowDays:90,lateCancellations:0,noShows:0,score:0,warningLevel:'NORMAL',selfBookingAllowed:true,acknowledgmentRequired:false,restriction:null},blockingReasons:[],policy:'ALL_OR_NOTHING',reservation:false,bookingLimits:{...policy,futureBookingCount:0,pendingBookingCount:0},occurrences:calendar.starts.map((startAt,ordinal)=>{const endAt=new Date(Date.parse(startAt)+1800000).toISOString(),available=startAt>now;return {ordinal,startAt,endAt,available,reasonCode:available?null:'TIME_POLICY',items:[item],totalOriginalAmount:'150000.00',totalDiscountAmount:'0.00',totalEstimatedAmount:'150000.00',assignments:available?[{selectionOrder:0,unitOrdinal:0,staffId,staffName:'Chuyên viên Mai',start:startAt,end:endAt}]:[]};})};result.canCreate=result.occurrences.every(row=>row.available);
   }else if(p==='/recurring'&&method==='POST'){if(createGate)await createGate;result={id:planId,resultVersion:1,occurrences:plan.occurrences.map(row=>({ordinal:row.ordinal,bookingId:row.bookingId}))};status=201;}
   else{status=501;result={message:'Unexpected customer test request: '+p};}
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
  });
  await cp.goto(base+'/customer/recurring?planId='+planId);const detail=cp.getByRole('region',{name:'Chi tiết kế hoạch định kỳ'});
  await expect(cp.getByRole('heading',{name:branches[0].name,exact:true}).first()).toBeVisible();await expect(cp.getByRole('button',{name:'Tạm dừng kế hoạch',exact:true})).toHaveCount(0);
  await cp.getByRole('button',{name:'Hủy lần hẹn 1',exact:true}).click();await expect(cp.getByRole('button',{name:'Xác nhận hủy lần hẹn',exact:true})).toBeDisabled();await cp.getByLabel('Lý do hủy',{exact:true}).fill('Bận việc cá nhân');await cp.getByRole('button',{name:'Xác nhận hủy lần hẹn',exact:true}).click();
  await expect(cp.getByRole('button',{name:'Hủy lần hẹn 1',exact:true})).toHaveCount(0);await expect(cp.getByRole('button',{name:'Hủy lần hẹn 2',exact:true})).toBeVisible();expect(actions[0]).toEqual({expectedVersion:1,reason:'Bận việc cá nhân'});
  await cp.getByRole('button',{name:'Lưu trữ kế hoạch',exact:true}).click();await expect(cp.getByRole('dialog')).toContainText('không hủy bất kỳ lần hẹn');await cp.getByRole('button',{name:'Xác nhận lưu trữ',exact:true}).click();await expect(cp.getByRole('button',{name:'Lưu trữ kế hoạch',exact:true})).toHaveCount(0);await expect(cp.getByRole('button',{name:'Hủy lần hẹn 2',exact:true})).toBeVisible();
  await cp.screenshot({path:path.join(out,'recurring-desktop.png'),fullPage:true});await cp.setViewportSize({width:390,height:844});expect(await cp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await cp.screenshot({path:path.join(out,'recurring-mobile.png'),fullPage:true});
  await cp.goto(base+'/customer/book?serviceId='+serviceId+'&repeat=1');await cp.getByLabel('Ngày bắt đầu',{exact:true}).fill('2027-01-31');await cp.getByLabel('Chu kỳ',{exact:true}).selectOption('MONTHLY');
  await expect(cp.getByRole('button',{name:'Xác nhận lịch định kỳ',exact:true})).toBeEnabled();await expect(cp.getByText('Chi nhánh nhận đặt trước tối đa',{exact:false})).toBeVisible();await expect(cp.getByText('tháng thiếu ngày',{exact:false})).toBeVisible();
  await cp.locator('input[type="time"]').fill('09:10');expect(await cp.locator('input[type="time"]').evaluate(input=>input.validity.stepMismatch)).toBe(false);
  await expect(cp.getByRole('button',{name:'Xác nhận lịch định kỳ',exact:true})).toBeEnabled();
  const before=previewCalls;await cp.getByLabel('Số lần hẹn',{exact:true}).fill('13');await expect(cp.getByText('Nhập ngày, giờ hợp lệ',{exact:false})).toBeVisible();expect(previewCalls).toBe(before);
  await cp.getByLabel('Số lần hẹn',{exact:true}).fill('2');await expect(cp.getByRole('button',{name:'Xác nhận lịch định kỳ',exact:true})).toBeEnabled();await cp.getByLabel('Số điện thoại',{exact:true}).fill('0901234567');
  let releaseCreate;createGate=new Promise(resolve=>releaseCreate=resolve);await cp.getByRole('button',{name:'Xác nhận lịch định kỳ',exact:true}).click();await expect(cp.getByRole('link',{name:'Lịch đơn',exact:true})).toHaveAttribute('aria-disabled','true');await cp.getByRole('link',{name:'Lịch đơn',exact:true}).click({force:true});await expect(cp).toHaveURL(/repeat=1/);releaseCreate();
  await expect(cp.getByRole('heading',{name:'Đã tạo 2 lịch định kỳ',exact:true})).toBeVisible();expect(errors).toEqual([]);
  console.log(JSON.stringify({status:'PASS',checks:['branch gate, weekly presets and seven-day payload','draft preserved across tabs, branch locked while saving','branch-specific hours and desktop/mobile layout','individual cancellation uses expected version and reason','archive preserves other bookings','minute-level recurring time such as 09:10 is valid','real preview contracts, policy limits and invalid input gate','navigation locked during recurring creation'],screenshots:out},null,2));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
function inputCalendar(input){return {frequency:input.frequency,startDate:input.startDate,preferredTime:input.preferredTime,occurrenceCount:input.occurrenceCount};}
