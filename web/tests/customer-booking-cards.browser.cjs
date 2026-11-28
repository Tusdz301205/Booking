const {chromium,expect}=require('@playwright/test'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const base=process.env.CUSTOMER_BOOKING_TEST_URL||'http://127.0.0.1:5197';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),userId=randomUUID(),sessionId=randomUUID(),branchId=randomUUID(),errors=[],writes=[],queries=[];
  const statuses=['PENDING','CONFIRMED','CHECKED_IN','COMPLETED','CANCELLED','REJECTED','EXPIRED','NO_SHOW'];
  const rows=statuses.map((status,index)=>({id:randomUUID(),bookingCode:'PRIVATE-FIXTURE-REFERENCE-'+index,status,version:1,branch:{id:branchId,name:index===1?'Nắng Móng Studio · Thảo Điền':'Lá Êm Spa · Bình Thạnh',address:'Khu vực Phan Văn Trị, Bình Thạnh, TP. Hồ Chí Minh'},startAt:'2026-10-28T03:56:00.000Z',endAt:'2026-10-28T04:26:00.000Z',totalEstimatedAmount:'120000.00',items:[{id:randomUUID(),serviceNameSnapshot:'Ngâm chân thảo mộc',variantNameSnapshot:index===1?'Gói chăm sóc nâng cao':null,staff:{name:'Bảo Ngân'}}]}));
  page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/api/v1/**',async route=>{
   const request=route.request(),url=new URL(request.url()),p=url.pathname.replace('/api/v1','');let data,code=200;
   if(request.method()!=='GET'&&!p.startsWith('/auth/'))writes.push(p);
   if(p==='/auth/refresh')data={accessToken:'fixture-customer-only',sessionId};
   else if(p==='/auth/context')data={sessionId,workspace:'CUSTOMER',user:{id:userId,email:'fixture@example.invalid',fullName:'Trần Vân Chi'},scopes:[{role:'CUSTOMER',businessId:null,branchId:null}]};
   else if(p==='/auth/logout')data={success:true};
   else if(p==='/saved-services')data={items:[],total:0,page:1,limit:10};
   else if(p==='/notifications/unread-count')data={unreadCount:3};
   else if(p==='/notifications')data={items:[],total:0,page:1,limit:20,unreadCount:0};
   else if(p==='/bookings/mine'){
    const tab=url.searchParams.get('tab');queries.push(tab);const items=tab==='completed'?rows.filter(r=>r.status==='COMPLETED'):tab==='cancelled'?[]:tab==='upcoming'?rows.filter(r=>['PENDING','CONFIRMED','CHECKED_IN'].includes(r.status)):rows;
    data={items,total:items.length,page:1,limit:10};
   }else{code=501;data={message:'Unexpected mock request '+p};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(base+'/customer/bookings?tab=all');const cards=page.locator('.bb-appointment-card');await expect(cards).toHaveCount(8);
  await expect(page.getByRole('heading',{name:'Lịch hẹn của tôi.',exact:true})).toBeVisible();await expect(page.locator('.bb-bookings-page__list-heading h2')).toContainText('Tất cả lịch hẹn');await expect(page.locator('.bb-bookings-page__list-heading h2 > span')).toHaveText('8');await expect(page.locator('.bb-bookings-page__hero').getByRole('link',{name:'Đặt lịch mới',exact:true})).toHaveAttribute('href','/explore');await expect(page.getByRole('link',{name:'Kế hoạch định kỳ',exact:true})).toHaveAttribute('href','/customer/recurring');
  const header=page.locator('.bb-customer-header--clear');await expect(header.getByRole('navigation',{name:'Điều hướng khách hàng'}).getByRole('link',{name:'Lịch hẹn của tôi',exact:true})).toHaveAttribute('aria-current','page');await expect(header.getByRole('link',{name:'Đặt lịch mới',exact:true})).toHaveAttribute('href','/explore');await expect(header.getByRole('link',{name:'Thông báo: 3 chưa đọc',exact:true})).toHaveAttribute('href','/customer/notifications');
  await header.getByRole('button',{name:/Mở menu tài khoản/}).click();const account=page.getByRole('dialog',{name:'Trần Vân Chi',exact:true});await expect(account).toBeVisible();await expect(account.getByRole('heading',{name:'Lịch hẹn & trải nghiệm',exact:true})).toBeVisible();await expect(account.getByRole('link',{name:/Hồ sơ cá nhân/})).toHaveAttribute('href','/customer/profile');await expect(account.getByRole('button',{name:'Đăng xuất',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(account).toHaveCount(0);await expect(header.getByRole('button',{name:/Mở menu tài khoản/})).toBeFocused();
  await expect(page.locator('.bb-appointments')).not.toContainText('Mã lịch:');await expect(page.locator('.bb-appointments')).not.toContainText('PRIVATE-FIXTURE-REFERENCE');
  await expect(cards.first()).toContainText('Ngâm chân thảo mộc');await expect(cards.first()).toContainText('Bảo Ngân');await expect(cards.first()).toContainText('10:56');await expect(cards.first()).toContainText('11:26');await expect(cards.first()).toContainText('120.000');await expect(cards.nth(1)).toContainText('Gói chăm sóc nâng cao');
  const colors=await page.locator('.bb-customer-booking-status').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).color));expect(new Set(colors).size).toBe(8);
  for(const state of ['PENDING','CONFIRMED'])await expect(page.locator(`.bb-appointment-card[data-status=${state}]`).getByRole('button',{name:'Đổi lịch',exact:true})).toBeVisible();
  for(const state of statuses.filter(s=>!['PENDING','CONFIRMED'].includes(s)))await expect(page.locator(`.bb-appointment-card[data-status=${state}]`).getByRole('button',{name:'Đổi lịch',exact:true})).toHaveCount(0);
  const dir=path.resolve('.local/customer-booking-cards');fs.mkdirSync(dir,{recursive:true});
  for(const viewport of [{width:1440,height:1000},{width:768,height:1024},{width:390,height:844},{width:320,height:700}]){
   await page.setViewportSize(viewport);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   const fits=await cards.evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1));expect(fits).toBe(true);
   expect(await header.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
   if(viewport.width===1440||viewport.width===390)await page.screenshot({path:path.join(dir,viewport.width===1440?'desktop.png':'mobile.png')});
  }
  await page.getByRole('button',{name:'Hoàn tất',exact:true}).click();await expect(cards).toHaveCount(1);await expect(cards.first().locator('.bb-customer-booking-status')).toHaveText('Đã hoàn tất');await expect(page).toHaveURL(/tab=completed/);await expect(page.locator('.bb-bookings-page__list-heading h2 > span')).toHaveText('1');await expect(page.getByRole('navigation',{name:'Phân trang lịch hẹn'})).toContainText('Hiển thị 1–1 trong 1 lịch hẹn');await expect(page.getByRole('button',{name:'Trang trước',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Trang sau',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Đã hủy',exact:true}).click();await expect(page.getByRole('heading',{name:'Chưa có lịch hẹn trong mục này.'})).toBeVisible();
  await page.getByRole('button',{name:'Sắp tới',exact:true}).click();await expect(cards).toHaveCount(3);expect(queries).toContain('upcoming');expect(writes).toEqual([]);expect(errors).toEqual([]);
  await page.setViewportSize({width:1440,height:900});
  let releaseChunk,chunkRequested;const requested=new Promise(resolve=>chunkRequested=resolve),gate=new Promise(resolve=>releaseChunk=resolve);
  await context.route('**/src/pages/Customer/CustomerSaved.jsx*',async route=>{chunkRequested();await gate;await route.continue();});
  await page.locator('.bb-customer-header__nav').getByRole('link',{name:'Đã lưu',exact:true}).click();await requested;
  await expect(header).toBeVisible();await expect(cards).toHaveCount(3);
  releaseChunk();await expect(page.getByRole('heading',{name:'Dịch vụ đã lưu',exact:true})).toBeVisible();await expect(header).toBeVisible();await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeLessThan(5);
  await page.locator('.bb-customer-header__nav').getByRole('link',{name:'Lịch hẹn của tôi',exact:true}).click();await expect(cards).toHaveCount(3);await expect(header).toBeVisible();expect(errors).toEqual([]);
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await page.getByRole('button',{name:'Mở menu tài khoản Trần Vân Chi',exact:true}).click();
  await page.locator('#customer-account-panel').getByRole('link',{name:/Dành cho cơ sở/}).click();
  await expect(page).toHaveURL(/\/for-business$/);await expect(page.locator('.bb-public-header--clear')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeLessThan(5);expect(errors).toEqual([]);
  await page.getByRole('link',{name:'Đăng ký cơ sở của bạn',exact:false}).first().click();
  await expect(page).toHaveURL(/\/register\/business$/);
  await expect(page.getByRole('heading',{name:'Đăng ký cơ sở của bạn',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Đăng xuất và đăng ký cơ sở',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Giữ tài khoản hiện tại',exact:true})).toHaveAttribute('href','/customer/bookings');
  expect(writes).toEqual([]);expect(errors).toEqual([]);
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:700}]){
   await page.setViewportSize(viewport);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await expect(page.getByRole('button',{name:'Đăng xuất và đăng ký cơ sở',exact:true})).toBeVisible();
   await page.screenshot({path:path.join(dir,'business-notice-'+viewport.width+'.png')});
  }
  await page.getByRole('button',{name:'Đăng xuất và đăng ký cơ sở',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Tạo tài khoản chủ doanh nghiệp',exact:true})).toBeVisible();
  await expect(page).toHaveURL(/\/register\/business$/);expect(errors).toEqual([]);
  console.log(JSON.stringify({status:'PASS',checks:['eight distinct status colors with icon and text','booking references hidden','real services/staff/variants/price and HCM date/time retained','reschedule availability unchanged','tabs and empty state retained','header stays visible during delayed first navigation','business link from scrolled customer page opens at top','1440/768/390/320px without horizontal overflow'],screenshots:dir}));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
