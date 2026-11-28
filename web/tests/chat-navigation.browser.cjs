const {chromium,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
const base=process.env.CHAT_TEST_URL||'http://127.0.0.1:5187';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage(),userId=randomUUID(),sessionId=randomUUID(),bookingId=randomUUID(),conversationId=randomUUID(),errors=[];
  const booking={id:bookingId,bookingCode:'FIXTURE',version:1,status:'CONFIRMED',branch:{id:randomUUID(),name:'Chi nhánh thử nghiệm',address:'18 Đường thử nghiệm'},startAt:'2030-12-01T03:00:00.000Z',endAt:'2030-12-01T04:00:00.000Z',totalOriginalAmount:'150000.00',totalDiscountAmount:'0.00',totalEstimatedAmount:'150000.00',contact:{name:'Khách thử nghiệm',phone:'0900000000'},items:[]};
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/v1/**',async route=>{
   const req=route.request(),p=new URL(req.url()).pathname.replace('/api/v1','');let data;
   if(p==='/auth/refresh')data={accessToken:'fixture-only',sessionId};
   else if(p==='/auth/context')data={sessionId,workspace:'CUSTOMER',user:{id:userId,email:'fixture@example.invalid',fullName:'Khách thử nghiệm'},scopes:[{role:'CUSTOMER',businessId:null,branchId:null}]};
   else if(p==='/notifications/unread-count')data={unreadCount:0};
   else if(p==='/bookings/'+bookingId)data=booking;
   else if(p==='/payments/bookings/'+bookingId+'/deposit')data={deposit:null};
   else if(p==='/chat/customer/conversations'&&req.method()==='POST'){expect(req.postDataJSON()).toEqual({bookingId});data={id:conversationId};}
   else if(p==='/chat/customer/conversations')data={items:[{id:conversationId,title:booking.branch.name,unreadCount:0}],total:1,page:1,limit:20};
   else if(p===`/chat/customer/conversations/${conversationId}/messages`)data={title:booking.branch.name,items:[{id:'fixture-message',conversationId,sequence:1,fromBranch:true,sender:{fullName:'Nhân viên chi nhánh'},body:'Chào bạn, chi nhánh có thể hỗ trợ gì cho lịch hẹn của bạn?',createdAt:'2026-11-24T03:00:00Z'}],hasMore:false,canSend:true,peerReadSequence:0};
   else data={items:[],total:0,page:1,limit:10};
   await route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  });
  const origin=`/customer/bookings?tab=all&bookingId=${bookingId}`;
  for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:1000});await page.goto(base+origin);
   const contact=page.getByRole('link',{name:'Nhắn tin chi nhánh',exact:true});
   await expect(contact).toBeVisible();expect((await contact.boundingBox()).height).toBeGreaterThanOrEqual(48);
   expect(await contact.evaluate(node=>getComputedStyle(node).backgroundColor)).toBe('rgb(48, 41, 31)');
   await page.screenshot({path:`.local/chat-navigation/booking-${width}.png`,fullPage:true});
   await contact.click();await expect(page.locator('.gm-chat-thread')).toBeVisible();
   await expect(page.locator('.gm-chat-bubble p')).toBeVisible();
   expect(await page.locator('.gm-chat-bubble p').evaluate(el=>getComputedStyle(el).fontSize)).toBe('16px');
   if(width===1440)expect((await page.locator('.gm-chat-stream').boundingBox()).height).toBeGreaterThan(500);
   await expect(page.getByRole('button',{name:'Về hộp thư',exact:true})).toBeVisible();
   await expect(page.locator('.gm-chat-return')).toHaveAttribute('href',origin);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.screenshot({path:`.local/chat-navigation/thread-${width}.png`});
   await page.getByRole('button',{name:'Về hộp thư',exact:true}).click();
   await expect(page.locator('.gm-chat-thread')).toHaveCount(0);await expect(page.locator('.gm-chat-inbox')).toBeVisible();
   await expect(page.locator('.gm-chat-return')).toHaveAttribute('href',origin);
   await page.locator('.gm-chat-return').click();await expect(page).toHaveURL(base+origin);await expect(contact).toBeVisible();
  }
  // A bookmarked conversation has a deterministic route back to its booking.
  await page.goto(base+`/customer/messages?bookingId=${bookingId}&conversationId=${conversationId}`);
  await expect(page.locator('.gm-chat-return')).toHaveAttribute('href',`/customer/bookings?bookingId=${bookingId}`);
  expect(errors).toEqual([]);
  console.log('PASS: prominent contact button; inbox and booking return paths; original booking tab retained; desktop/mobile/320px');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
