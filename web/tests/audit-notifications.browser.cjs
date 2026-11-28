const {chromium,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
const base=process.env.AUDIT_WEB_URL||'http://127.0.0.1:5187';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(10000);
  const userId=randomUUID(),sessionId=randomUUID(),bookingId=randomUUID(),requestId=randomUUID(),errors=[],calls=[];
  let listGate=null;
  const notes=[{id:randomUUID(),type:'BOOKING_CONFIRMED',title:'Lịch của bạn đã được xác nhận',body:'Mở lịch để xem thông tin.',createdAt:new Date().toISOString(),readAt:null,bookingId,target:{kind:'BOOKING',id:bookingId}},{id:randomUUID(),type:'BOOKING_CHANGE_APPROVED',title:'Đề nghị đã được duyệt',body:'Mở lịch để xem kết quả.',createdAt:new Date().toISOString(),readAt:null,bookingId,changeRequestId:requestId,target:{kind:'CHANGE_REQUEST',id:requestId,bookingId}}];
  page.on('pageerror',error=>errors.push(error.message));
  let releaseModule;const moduleGate=new Promise(resolve=>releaseModule=resolve);await context.route('**/src/components/notifications/NotificationCenter.jsx*',async route=>{await moduleGate;await route.continue();});
  await context.route('**/api/v1/**',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname.replace('/api/v1','');calls.push({p,method:req.method()});let result,status=200;
   if(p==='/auth/refresh')result={accessToken:'test-only',sessionId};
   else if(p==='/auth/context')result={sessionId,workspace:'CUSTOMER',user:{id:userId,email:'test@example.invalid',fullName:'Khách kiểm thử'},scopes:[{role:'CUSTOMER',businessId:null,branchId:null}]};
   else if(p==='/notifications/unread-count')result={unreadCount:notes.filter(n=>!n.readAt).length};
   else if(p==='/notifications/read-all'){for(const note of notes)note.readAt=new Date().toISOString();result={updated:2};}
   else if(p.startsWith('/notifications/')&&p.endsWith('/read')){const item=notes.find(n=>p.includes(n.id));item.readAt=new Date().toISOString();result=item;}
   else if(p==='/notifications'){if(listGate)await listGate;const state=url.searchParams.get('state'),items=notes.filter(n=>state==='unread'?!n.readAt:state==='read'?!!n.readAt:true);result={items,total:items.length,unreadCount:notes.filter(n=>!n.readAt).length,page:1,limit:20};}
   else if(p==='/bookings/'+bookingId)result={id:bookingId,bookingCode:'BB-TEST',status:'CONFIRMED',version:1,startAt:'2050-01-03T02:00:00.000Z',endAt:'2050-01-03T02:30:00.000Z',totalEstimatedAmount:'150000.00',items:[],branch:{id:randomUUID(),name:'Beauty Studio',address:'18 Nguyễn Huệ'}};
   else if(p==='/bookings/change-requests/'+requestId)result={id:requestId,bookingId,booking:{id:bookingId}};
   else if(p==='/bookings/change-requests/mine')result={items:[],total:0,page:1,limit:10};
   else{status=501;result={message:'Unexpected mock request: '+p};}
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(base+'/customer/notifications',{waitUntil:'domcontentloaded'});await expect(page.locator('.bb-customer-header')).toBeVisible();await page.evaluate(()=>{window.__inboxHeader=document.querySelector('.bb-customer-header');});releaseModule();await expect(page.getByRole('heading',{name:'Thông báo',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'Thông báo: 2 chưa đọc',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/Lịch của bạn đã được xác nhận/})).toBeEnabled();
  expect(await page.evaluate(()=>window.__inboxHeader===document.querySelector('.bb-customer-header'))).toBe(true);
  const before=await page.locator('.bb-notification-results').boundingBox(),headerBefore=await page.locator('.bb-customer-header').boundingBox();let release;listGate=new Promise(resolve=>release=resolve);
  await page.getByRole('button',{name:'Tải lại thông báo',exact:true}).click();await expect(page.locator('.bb-notification-results')).toHaveAttribute('aria-busy','true');await expect(page.getByRole('button',{name:/Lịch của bạn đã được xác nhận/})).toBeVisible();await expect(page.getByRole('button',{name:/Lịch của bạn đã được xác nhận/})).toBeDisabled();const pending=await page.locator('.bb-notification-results').boundingBox();expect(Math.abs(before.y-pending.y)).toBeLessThanOrEqual(1);expect(Math.abs(before.height-pending.height)).toBeLessThanOrEqual(1);expect((await page.locator('.bb-customer-header').boundingBox()).y).toBe(headerBefore.y);release();listGate=null;await expect(page.getByRole('button',{name:/Lịch của bạn đã được xác nhận/})).toBeEnabled();
  const listCalls=calls.filter(c=>c.p==='/notifications').length;await page.getByRole('link',{name:'Thông báo: 2 chưa đọc',exact:true}).click();await expect(page.locator('.bb-notification-results')).toHaveAttribute('aria-busy','false');expect(calls.filter(c=>c.p==='/notifications').length).toBe(listCalls);
  await page.getByRole('button',{name:/Lịch của bạn đã được xác nhận/}).click();await expect(page.getByRole('dialog')).toBeVisible();await expect(page.getByRole('button',{name:'Xem lịch hẹn',exact:true})).toBeEnabled();expect(calls.filter(c=>c.method==='PATCH')).toHaveLength(1);
  await page.getByRole('button',{name:'Xem lịch hẹn',exact:true}).click();await expect(page).toHaveURL(new RegExp('/customer/bookings\\?bookingId='+bookingId));await expect(page.getByRole('heading',{name:'Beauty Studio',exact:true})).toBeVisible();
  await page.goto(base+'/customer/notifications');await page.getByRole('button',{name:/Đề nghị đã được duyệt/}).click();await expect(page.getByRole('button',{name:'Xem yêu cầu',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Xem yêu cầu',exact:true}).click();await expect(page).toHaveURL(new RegExp('/customer/bookings\\?bookingId='+bookingId));expect(calls.some(c=>c.p==='/bookings/change-requests/'+requestId)).toBe(true);
  await page.goto(base+'/customer/notifications');await expect(page.getByText('Bạn đã đọc tất cả thông báo.',{exact:true})).toBeVisible();await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
  console.log('PASS customer inbox: stable list/header under delayed reload, repeated bell no navigation, read/count/verified links and mobile layout');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
