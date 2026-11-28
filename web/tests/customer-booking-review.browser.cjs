const {chromium,expect}=require('@playwright/test'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const base=process.env.CUSTOMER_BOOKING_TEST_URL||'http://127.0.0.1:5197';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),userId=randomUUID(),sessionId=randomUUID(),bookingId=randomUUID(),branchId=randomUUID(),staffId=randomUUID(),itemId=randomUUID(),secondId=randomUUID(),writes=[],errors=[];
  let review=null,failRead=true,failPost=false,bookingStatus='COMPLETED',gate=null,uploads=0,changeHistory=[];
  const photoId=randomUUID(),mediaId=randomUUID(),image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4X1HxHwAHWALv+G003AAAAABJRU5ErkJggg==','base64');
  const booking=()=>({id:bookingId,bookingCode:'PRIVATE-TEST',version:3,status:bookingStatus,branch:{id:branchId,name:'Lá Êm Spa · Bình Thạnh',address:'Địa chỉ thử nghiệm'},startAt:'2026-10-28T03:56:00.000Z',endAt:'2026-10-28T05:11:00.000Z',totalOriginalAmount:'350000.00',totalDiscountAmount:'0.00',totalEstimatedAmount:'350000.00',contact:{name:'Trần Vân Chi',phone:'0900000000'},items:[{id:itemId,staffId,staff:{id:staffId,name:'Bảo Ngân'},serviceNameSnapshot:'Ngâm chân thảo mộc',durationSnapshot:30,priceFinalSnapshot:'120000.00'},{id:secondId,staffId:randomUUID(),staff:{name:'Lan Phương'},serviceNameSnapshot:'Chăm sóc cổ vai gáy',durationSnapshot:45,priceFinalSnapshot:'230000.00'}]});
  await context.addInitScript(()=>{window.__reviewScrollCalls=0;const original=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(...args){if(this.classList.contains('bb-customer-review__heading'))window.__reviewScrollCalls++;return original.apply(this,args);};});
  page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/api/v1/**',async route=>{
   const request=route.request(),url=new URL(request.url()),p=url.pathname.replace('/api/v1','');let data,code=200;
   if(p==='/auth/refresh')data={accessToken:'fixture-customer-only',sessionId};
   else if(p==='/auth/context')data={sessionId,workspace:'CUSTOMER',user:{id:userId,email:'fixture@example.invalid',fullName:'Trần Vân Chi'},scopes:[{role:'CUSTOMER',businessId:null,branchId:null}]};
   else if(p==='/notifications/unread-count')data={unreadCount:0};
   else if(p==='/notifications')data={items:[],total:0,page:1,limit:20,unreadCount:0};
   else if(p===`/bookings/${bookingId}`)data=booking();
   else if(p==='/bookings/mine')data={items:[booking()],total:1,page:1,limit:10};
   else if(p==='/bookings/change-requests/mine')data={items:changeHistory,total:changeHistory.length,page:1,limit:10};
   else if(p===`/reviews/booking/${bookingId}`){if(failRead){code=503;data={message:'Chưa tải được đánh giá'};}else data={bookingId,eligible:!review&&bookingStatus==='COMPLETED',review};}
   else if(p===`/reviews/booking/${bookingId}/photos`){uploads++;expect(request.headers()['content-type']).toContain('multipart/form-data');code=201;data={id:photoId,mediaId,mimeType:'image/png',sizeBytes:image.length};}
   else if(p===`/media/${mediaId}/content`)return route.fulfill({status:200,contentType:'image/png',body:image});
   else if(p==='/reviews'&&request.method()==='POST'){
    const body=request.postDataJSON();writes.push(body);if(gate)await gate;
    if(review){code=409;data={message:'Booking already reviewed'};}else{review={id:randomUUID(),bookingId,rating:body.rating,comment:body.comment||null,itemRatings:body.itemRatings,photos:body.photoIds?.map(id=>({id,mediaId,contentUrl:'/api/v1/media/'+mediaId+'/content'}))||[],createdAt:new Date().toISOString(),visibility:'PUBLIC'};if(failPost){code=503;data={message:'Lost acknowledgement'};}else{code=201;data=review;}}
   }else{code=501;data={message:'Unexpected fixture '+p};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(data)}).catch(()=>{});
  });
  const goto=()=>page.goto(base+`/customer/bookings?tab=completed&bookingId=${bookingId}`);
  await goto();let panel=page.locator('.bb-customer-review');await expect(panel.getByRole('alert')).toBeVisible();await expect(panel.getByRole('button',{name:'Gửi đánh giá',exact:true})).toHaveCount(0);failRead=false;await panel.getByRole('button',{name:'Tải lại phần đánh giá',exact:true}).click();await expect(panel.getByRole('button',{name:'Gửi đánh giá',exact:true})).toBeDisabled();
  await panel.getByRole('group',{name:'Đánh giá chung về cơ sở',exact:true}).getByRole('radio',{name:'5 sao',exact:true}).check();
  await panel.getByLabel('Bình luận về cơ sở (không bắt buộc)',{exact:true}).fill('Không gian sạch, đón tiếp chu đáo.');
  await panel.getByLabel('Bình luận dịch vụ 1 và nhân viên (không bắt buộc)',{exact:true}).fill('Bảo Ngân làm nhẹ nhàng.');await panel.getByRole('button',{name:'Gửi đánh giá',exact:true}).click();await expect(panel.getByRole('alert')).toContainText('Hãy chọn số sao');expect(writes.length).toBe(0);
  await panel.getByRole('group',{name:'Đánh giá dịch vụ 1: Ngâm chân thảo mộc',exact:true}).getByRole('radio',{name:'4 sao',exact:true}).check();
  await panel.getByRole('group',{name:'Đánh giá dịch vụ 2: Chăm sóc cổ vai gáy',exact:true}).getByRole('radio',{name:'5 sao',exact:true}).check();
  await panel.getByLabel('Bình luận dịch vụ 2 và nhân viên (không bắt buộc)',{exact:true}).fill('Lan Phương tư vấn kỹ.');
  const picker=panel.getByLabel('Chọn ảnh trải nghiệm',{exact:true});
  await picker.setInputFiles({name:'wrong.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});await expect(panel.getByRole('alert')).toContainText('Chọn ảnh JPG');expect(uploads).toBe(0);
  const file=name=>({name,mimeType:'image/png',buffer:image});await picker.setInputFiles(Array.from({length:6},(_,i)=>file(i+'.png')));await expect(panel.getByRole('alert')).toContainText('tối đa 5 ảnh');await picker.setInputFiles([file('experience.png'),file('remove.png')]);await expect(panel.locator('.bb-review-photo-picker__grid img')).toHaveCount(2);await panel.getByRole('button',{name:'Xóa ảnh 2',exact:true}).click();await expect(panel.locator('.bb-review-photo-picker__grid img')).toHaveCount(1);expect(uploads).toBe(0);
  const dir=path.resolve('.local/customer-booking-review');fs.mkdirSync(dir,{recursive:true});await panel.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(dir,'desktop.png')});
  for(const viewport of [{width:390,height:844},{width:320,height:700}]){await page.setViewportSize(viewport);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(panel.getByRole('button',{name:'Gửi đánh giá',exact:true})).toBeEnabled();}await page.screenshot({path:path.join(dir,'mobile.png')});
  let release;gate=new Promise(r=>release=r);await panel.getByRole('button',{name:'Gửi đánh giá',exact:true}).click();await expect(panel.getByRole('button',{name:'Gửi đánh giá',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Quay lại lịch hẹn',exact:true})).toBeDisabled();release();gate=null;
  await expect(panel.getByRole('heading',{name:'Đánh giá của bạn',exact:true})).toBeVisible();await expect(page.getByRole('status').filter({hasText:'\u0110\u00e3 g\u1eedi \u0111\u00e1nh gi\u00e1 th\u00e0nh c\u00f4ng'})).toBeVisible();expect(await page.evaluate(()=>window.__reviewScrollCalls)).toBe(0);expect(writes.length).toBe(1);expect(writes[0]).toEqual({bookingId,rating:5,comment:'Không gian sạch, đón tiếp chu đáo.',itemRatings:[{bookingServiceId:itemId,rating:4,comment:'Bảo Ngân làm nhẹ nhàng.'},{bookingServiceId:secondId,rating:5,comment:'Lan Phương tư vấn kỹ.'}],photoIds:[photoId]});expect(uploads).toBe(1);await expect(panel.getByRole('link',{name:'Mở ảnh trải nghiệm 1',exact:true})).toBeVisible();await expect(panel).toContainText('Bảo Ngân');await expect(panel).toContainText('Lan Phương');await expect(panel.getByRole('button',{name:'Gửi đánh giá',exact:true})).toHaveCount(0);
  await page.reload();await expect(panel.getByRole('heading',{name:'Đánh giá của bạn',exact:true})).toBeVisible();expect(writes.length).toBe(1);
  review=null;failPost=true;await page.reload();await panel.getByRole('group',{name:'Đánh giá chung về cơ sở',exact:true}).getByRole('radio',{name:'5 sao',exact:true}).check();await panel.getByRole('button',{name:'Gửi đánh giá',exact:true}).click();await expect(panel.getByRole('heading',{name:'Đánh giá của bạn',exact:true})).toBeVisible();expect(writes.length).toBe(2);expect(writes[1].itemRatings).toEqual([]);
  await expect(page.locator('.bb-appointment-changes')).toHaveCount(0);
  changeHistory=[{id:randomUUID(),bookingId,booking:{id:bookingId},status:'APPROVED',requestType:'RESCHEDULE',pendingEffective:false,reason:'Khách đã đổi giờ trước khi hoàn thành.',reviewNote:null,proposedStartAt:'2026-10-28T03:56:00.000Z'}];await page.reload();const past=page.locator('.bb-appointment-changes');await expect(past.getByRole('heading',{name:'Lịch sử thay đổi lịch hẹn',exact:true})).toBeVisible();await expect(past.getByRole('button',{name:'Cập nhật lịch hẹn và yêu cầu',exact:true})).toHaveCount(0);await expect(past.getByRole('button',{name:'Yêu cầu đổi lịch',exact:true})).toHaveCount(0);await past.locator('summary').click();await expect(past).toContainText('Khách đã đổi giờ trước khi hoàn thành.');
  changeHistory=[];bookingStatus='CONFIRMED';await page.reload();await expect(panel).toHaveCount(0);await expect(page.locator('.bb-appointment-changes').getByRole('button',{name:'Yêu cầu đổi lịch',exact:true})).toBeVisible();expect(errors).toEqual([]);
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:700}]){
   await page.setViewportSize(viewport);await page.goto(base+'/customer/bookings?tab=upcoming');
   const view=page.getByRole('button',{name:'Xem chi tiết',exact:true});await view.scrollIntoViewIfNeeded();await view.click();
   await expect(page.getByRole('heading',{name:'Lá Êm Spa · Bình Thạnh',exact:true})).toBeVisible();
   await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeLessThan(5);
   const changes=page.locator('.bb-appointment-changes');await changes.scrollIntoViewIfNeeded();
   await expect(changes).toContainText('Chọn ngày và khung giờ phù hợp hơn');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.screenshot({path:path.join(dir,'changes-'+viewport.width+'.png')});
   await changes.getByRole('button',{name:/Gửi đề nghị hủy/}).click();await expect(page.getByRole('dialog')).toBeVisible();
   await expect(page.getByRole('dialog').getByLabel('Lý do yêu cầu',{exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
  console.log(JSON.stringify({status:'PASS',checks:['review lifecycle and photo uploads','completed booking hides unavailable changes; existing history remains','upcoming detail starts at top after card navigation','change request options and cancel dialog','1440px, 390px and 320px without horizontal overflow'],screenshots:dir}));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
