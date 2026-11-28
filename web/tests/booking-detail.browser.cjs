const {chromium,expect}=require('@playwright/test'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const base=process.env.BOOKING_DETAIL_TEST_URL||'http://127.0.0.1:5197';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),businessId=randomUUID(),branchId=randomUUID(),bookingId=randomUUID(),conversationId=randomUUID(),userId=randomUUID(),sessionId=randomUUID(),staffId=randomUUID(),errors=[],writes=[];
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const branch={id:branchId,businessId,name:'Lá Êm Spa · Bình Thạnh',address:'Khu vực Phan Văn Trị, Bình Thạnh, TP. Hồ Chí Minh',status:'APPROVED'},business={id:businessId,name:'Lá Êm Spa',status:'APPROVED'};
  let status='CONFIRMED',version=1,failHistory=false;
  const booking=()=>({id:bookingId,bookingCode:'BB-TEST-281028-SOON',version,status,branch:{...branch,business},startAt:today+'T10:56:00+07:00',endAt:today+'T11:26:00+07:00',pendingExpiresAt:null,serviceUnitCount:1,totalOriginalAmount:'150000.00',totalDiscountAmount:'30000.00',totalEstimatedAmount:'120000.00',contact:{name:'Trần Vân Chi',phone:'0900000000'},note:'Khách muốn được tư vấn trước khi thực hiện dịch vụ.',items:[{id:randomUUID(),staffId,staff:{id:staffId,name:'Bảo Ngân'},serviceNameSnapshot:'Ngâm chân thảo mộc',categoryNameSnapshot:'Spa',durationSnapshot:30,startAt:today+'T10:56:00+07:00',endAt:today+'T11:26:00+07:00',priceOriginalSnapshot:'150000.00',discountSnapshot:'30000.00',priceFinalSnapshot:'120000.00',promotionNameSnapshot:'Ưu đãi chăm sóc',promotionTypeSnapshot:'PERCENT',promotionValueSnapshot:'20.00'}]});
  const history=()=>[{id:'latest',fromStatus:'PENDING',toStatus:status,occurredAt:today+'T10:11:00+07:00',reason:'Xác nhận lịch hẹn theo yêu cầu của khách. '+ 'Ghi chú thử nghiệm dài để kiểm tra xuống dòng. '.repeat(6)},{id:'first',fromStatus:null,toStatus:'PENDING',occurredAt:today+'T09:56:00+07:00',reason:'MANUAL_SPA_COMPLETION_REVIEW_20261028: synthetic manual test fixture'}];
  page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/api/v1/**',async route=>{
   const request=route.request(),url=new URL(request.url()),p=url.pathname.replace('/api/v1',''),method=request.method();let data,code=200;
   const envelope=items=>({items,total:items.length,page:1,limit:20});
   if(p==='/auth/refresh')data={accessToken:'fixture-owner-only',sessionId};
   else if(p==='/auth/context')data={sessionId,workspace:'SALON',user:{id:userId,email:'owner@example.invalid',fullName:'Chủ spa kiểm thử'},scopes:[{role:'BUSINESS_OWNER',businessId,branchId:null}]};
   else if(p==='/business/mine')data=envelope([business]);
   else if(p===`/business/${businessId}`)data=business;
   else if(p===`/branches/business/${businessId}/manage`)data=envelope([branch]);
   else if(p===`/branches/${branchId}/manage`||p===`/branches/${branchId}`)data=branch;
   else if(p==='/notifications/unread-count')data={unreadCount:0};
   else if(p==='/notifications')data={...envelope([]),unreadCount:0};
   else if(p===`/payments/bookings/${bookingId}/deposit`)data={deposit:null};
   else if(p==='/chat/branch/conversations')data=envelope([{id:conversationId,title:'Trần Vân Chi',branchName:branch.name,unreadCount:0}]);
   else if(p===`/chat/branch/conversations/${conversationId}/messages`)data={title:'Trần Vân Chi',branchName:branch.name,items:[],hasMore:false,canSend:true};
   else if(p.startsWith('/bookings/by-branch/'))data={...envelope([booking()]),limit:Number(url.searchParams.get('limit')||20)};
   else if(p===`/staff/branch/${branchId}/manage`)data=envelope([{id:staffId,branchId,name:'Bảo Ngân'}]);
   else if(p.endsWith('/working-hours/manage'))data={configured:false,days:[]};
   else if(p.endsWith('/holidays/manage'))data=envelope([]);
   else if(p===`/bookings/${bookingId}/history`){if(failHistory){code=503;data={message:'Không tải được lịch sử thử nghiệm'};}else data=envelope(history());}
   else if(p===`/bookings/${bookingId}`)data=booking();
   else if(p===`/bookings/${bookingId}/checkin`||p===`/bookings/${bookingId}/status`||p===`/bookings/${bookingId}/cancel`){const body=request.postDataJSON();expect(body.expectedVersion).toBe(version);writes.push({method,path:p,body});status=p.endsWith('/checkin')?'CHECKED_IN':p.endsWith('/cancel')?'CANCELLED':body.status;version++;data={id:bookingId,status,version};}
   else {code=501;data={message:'Unexpected fixture '+p};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(base+'/salon/appointments?businessId='+businessId);
  const event=page.locator('.bb-day-event').first();await expect(event).toHaveAttribute('aria-label',/Ngâm chân thảo mộc/);
  await page.getByRole('button').filter({hasText:'Trần Vân Chi'}).first().click();
  const drawer=page.locator('.bb-booking-detail');await expect(drawer).toBeVisible();await expect(drawer.locator('.bb-booking-detail__schedule')).toContainText('10:56');await expect(drawer.locator('.bb-booking-detail__status')).toHaveText('Đã xác nhận');await expect(drawer).toContainText('Bảo Ngân');await expect(drawer.locator('.bb-booking-detail__total')).toContainText('120.000');
  await expect(drawer.locator('.bb-booking-detail__disclosure')).not.toHaveAttribute('open');
  await expect(drawer.locator('.bb-booking-detail__history-details')).not.toHaveAttribute('open');
  await expect(drawer).not.toContainText('MANUAL_SPA_COMPLETION_REVIEW');await expect(drawer.locator('.bb-booking-detail__timeline')).toContainText('Xác nhận lịch hẹn theo yêu cầu của khách.');await expect(drawer.locator('.bb-booking-detail__timeline > li')).toHaveCount(2);
  await drawer.getByText('Chi tiết giá & dịch vụ',{exact:true}).click();await expect(drawer).toContainText('Ưu đãi chăm sóc');
  const dir=path.resolve('.local/booking-detail-design');fs.mkdirSync(dir,{recursive:true});
  await page.screenshot({path:path.join(dir,'desktop.png')});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844},{width:320,height:640},{width:844,height:390}]){
   await page.setViewportSize(viewport);await expect(drawer.getByRole('button',{name:'Ghi nhận check-in',exact:true})).toBeVisible();
   const geometry=await drawer.evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,overflow:el.scrollWidth>el.clientWidth,footerBottom:el.querySelector('footer').getBoundingClientRect().bottom,body:el.querySelector('.bb-scrollbar').getBoundingClientRect().height}));expect(geometry.width).toBeLessThanOrEqual(viewport.width);expect(geometry.height).toBeLessThanOrEqual(viewport.height+1);expect(geometry.overflow).toBe(false);expect(geometry.footerBottom).toBeLessThanOrEqual(viewport.height+1);expect(geometry.body).toBeGreaterThan(90);
   const bar=await drawer.locator('footer').boundingBox();expect(bar.height).toBeLessThan(90);
   await drawer.getByRole('button',{name:'Thao tác khác',exact:true}).click();const menu=drawer.getByRole('group',{name:'Thao tác bổ sung'});await expect(menu).toBeVisible();const box=await menu.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.y).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(viewport.width+1);await drawer.getByRole('button',{name:'Hủy lịch hẹn',exact:true}).focus();await page.keyboard.press('Escape');await expect(menu).toHaveCount(0);await expect(drawer).toBeVisible();await expect(drawer.getByRole('button',{name:'Thao tác khác',exact:true})).toBeFocused();
  }
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(dir,'mobile.png')});
  await drawer.getByRole('button',{name:'Thao tác khác',exact:true}).click();await drawer.getByRole('button',{name:'Hủy lịch hẹn',exact:true}).click();const decision=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Hủy lịch hẹn',exact:true})});await expect(decision).toBeVisible();expect(writes.length).toBe(0);await decision.getByRole('button',{name:'Quay lại',exact:true}).click();await expect(decision).toHaveCount(0);
  await drawer.getByRole('button',{name:'Ghi nhận check-in',exact:true}).click();await expect(drawer.locator('.bb-booking-detail__status')).toHaveText('Đã đến');await expect(drawer.getByRole('button',{name:'Hoàn tất lịch hẹn',exact:true})).toBeVisible();expect(writes[0].body).toEqual({expectedVersion:1});
  await drawer.getByRole('button',{name:'Hoàn tất lịch hẹn',exact:true}).click();await expect(drawer.locator('.bb-booking-detail__status')).toHaveText('Hoàn thành');expect(writes[1].body).toEqual({status:'COMPLETED',expectedVersion:2});await expect(drawer.getByRole('button',{name:'Hủy lịch hẹn',exact:true})).toHaveCount(0);
  failHistory=true;await drawer.getByRole('button',{name:'Tải lại chi tiết',exact:true}).click();await expect(drawer.getByRole('alert')).toBeVisible();await expect(drawer.getByRole('button',{name:'Hoàn tất lịch hẹn',exact:true})).toHaveCount(0);await expect(drawer.getByRole('button',{name:'Thử lại',exact:true})).toBeVisible();failHistory=false;await drawer.getByRole('button',{name:'Thử lại',exact:true}).click();await expect(drawer.locator('.bb-booking-detail__status')).toHaveText('Hoàn thành');
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(base+`/salon/appointments?businessId=${businessId}&branchId=${branchId}&bookingId=${bookingId}`);
  await expect(drawer).toBeVisible();await expect(page.locator('.bb-day-event').first()).toBeVisible();
  await expect(page.getByText('Lịch hẹn từ thông báo',{exact:true})).toHaveCount(0);
  await drawer.locator('.bb-booking-detail__disclosure > summary').click();await expect(drawer).toContainText('Lịch hẹn này không có khoản cọc');
  await drawer.locator('.bb-booking-detail__disclosure > summary').click();
  await page.screenshot({path:path.join(dir,'deep-link-desktop.png')});
  await page.evaluate(()=>window.originalCalendar=document.querySelector('.bb-owner-appointments'));
  await drawer.getByRole('button',{name:'Đóng chi tiết',exact:true}).click();await expect(drawer).toHaveCount(0);
  expect(await page.evaluate(()=>document.querySelector('.bb-owner-appointments')===window.originalCalendar)).toBe(true);
  await expect(page.locator('.bb-day-event').first()).toBeVisible();
  await page.goto(base+`/salon/messages?businessId=${businessId}&branchId=${branchId}&conversationId=${conversationId}`);
  await expect(page.locator('.gm-chat-thread')).toBeVisible();
  expect((await page.locator('.gm-chat-stream').boundingBox()).height).toBeGreaterThan(350);
  await page.screenshot({path:path.join(dir,'owner-chat-desktop.png')});
  expect(errors).toEqual([]);console.log(JSON.stringify({status:'PASS',screenshots:dir,checks:['desktop/mobile/320px/short-landscape contained drawer with reachable footer','service pricing/promotion and actual staff retained','destructive action keeps reason dialog and does not mutate on open','check-in/completion keep expectedVersion and original API paths','completed state has no invalid actions','reload failure clears actionable stale detail and retries','deep links retain the mounted calendar behind the drawer','payment/history collapsed on open; payment details remain reachable','owner chat stream has more than 350px at desktop viewport'],mockWrites:writes.length}));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
