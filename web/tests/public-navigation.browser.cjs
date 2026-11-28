const {chromium,expect}=require('@playwright/test'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const base=process.env.PUBLIC_NAV_TEST_URL||'http://127.0.0.1:5197';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const errors=[],dir=path.resolve('.local/public-navigation');fs.mkdirSync(dir,{recursive:true});
  for(const mode of ['CUSTOMER','SALON','PLATFORM','GUEST']){
   const context=await browser.newContext({viewport:{width:1440,height:960}}),page=await context.newPage(),sessionId=randomUUID(),userId=randomUUID(),businessId=randomUUID();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
   await context.route('**/api/v1/**',async route=>{const u=new URL(route.request().url()),p=u.pathname.replace('/api/v1','');let code=200,data;
    if(p==='/auth/refresh'){if(mode==='GUEST'){code=401;data={message:'Not signed in'};}else data={accessToken:'fixture-navigation-only',sessionId};}
    else if(p==='/auth/context')data={sessionId,workspace:mode,user:{id:userId,fullName:'Trần Vân Chi',email:'fixture@example.invalid'},scopes:[{role:mode==='CUSTOMER'?'CUSTOMER':mode==='SALON'?'BUSINESS_OWNER':'PLATFORM_ADMIN',businessId:mode==='SALON'?businessId:null,branchId:null}]};
    else if(p==='/notifications/unread-count')data={unreadCount:0};
    else data={items:[],total:0,page:1,limit:Number(u.searchParams.get('limit')||20)};
    await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(data)});
   });
   await page.goto(base+'/for-business');const header=page.locator('.bb-public-header--clear');await expect(header).toBeVisible();
   const nav=header.getByRole('navigation',{name:'Điều hướng chính'});await expect(nav.getByRole('link',{name:'Dành cho cơ sở',exact:true})).toHaveAttribute('href','/for-business');await expect(header.locator('.bb-public-actions').getByRole('link',{name:'Đặt lịch',exact:true})).toHaveAttribute('href','/explore');
   if(mode==='CUSTOMER'){
    const trigger=header.getByRole('button',{name:'Tài khoản',exact:true});await expect(trigger).toBeVisible();await trigger.click();const account=header.getByRole('navigation',{name:'Tài khoản của tôi',exact:true});await expect(account.getByRole('link',{name:/Lịch hẹn của tôi/})).toHaveAttribute('href','/customer/bookings');await expect(account.getByRole('link',{name:/Hồ sơ cá nhân/})).toHaveAttribute('href','/customer/profile');await account.getByRole('link',{name:/Lịch hẹn của tôi/}).focus();await page.keyboard.press('Escape');await expect(account).toHaveCount(0);await expect(trigger).toBeFocused();
    await page.screenshot({path:path.join(dir,'desktop.png')});await trigger.click();await page.screenshot({path:path.join(dir,'account.png')});await page.mouse.click(20,500);await expect(trigger).toHaveAttribute('aria-expanded','false');
   }else await expect(header.locator('.bb-public-actions').getByRole('link',{name:mode==='GUEST'?'Đăng nhập':'Vào hệ thống',exact:true})).toHaveAttribute('href',mode==='GUEST'?'/login':mode==='SALON'?'/salon':'/admin');
   for(const viewport of [{width:1100,height:900},{width:1024,height:900},{width:390,height:844},{width:320,height:700}]){await page.setViewportSize(viewport);const fits=await header.evaluate(el=>el.scrollWidth<=el.clientWidth+1);expect(fits).toBe(true);}
   await page.setViewportSize({width:390,height:844});await header.getByRole('button',{name:'Mở menu',exact:true}).click();const mobile=page.getByRole('navigation',{name:'Điều hướng di động'});await expect(mobile).toBeVisible();await expect(mobile.getByRole('link',{name:'Dành cho cơ sở',exact:false})).toHaveAttribute('href','/for-business');await expect(mobile.getByRole('link',{name:'Đặt lịch',exact:true})).toHaveAttribute('href','/explore');if(mode==='CUSTOMER'){await expect(mobile.getByRole('link',{name:'Lịch hẹn của tôi',exact:true})).toHaveAttribute('href','/customer/bookings');await page.screenshot({path:path.join(dir,'mobile.png')});}
   await page.keyboard.press('Escape');await expect(mobile).toHaveCount(0);await expect(header.getByRole('button',{name:'Mở menu',exact:true})).toBeFocused();await context.close();
  }
  expect(errors).toEqual([]);console.log(JSON.stringify({status:'PASS',checks:['business entry separated from customer actions','customer dropdown links to appointments/profile','guest/owner/admin destinations retained','desktop account Escape/outside click and focus return','mobile guest/customer/owner/admin grouped links and Escape','1440/1100/1024/390/320px header without overflow'],screenshots:dir}));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
