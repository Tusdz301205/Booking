const {chromium,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
const base=process.env.CUSTOMER_NAV_TEST_URL||'http://127.0.0.1:5187';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const page=await context.newPage(),sessionId=randomUUID(),userId=randomUUID(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/api/v1/**',async route=>{
   const p=new URL(route.request().url()).pathname.replace('/api/v1','');
   let data;
   if(p==='/auth/refresh')data={accessToken:'fixture-only',sessionId};
   else if(p==='/auth/context')data={sessionId,workspace:'CUSTOMER',user:{id:userId,email:'fixture@example.invalid',fullName:'Navigation test'},scopes:[{role:'CUSTOMER',businessId:null,branchId:null}]};
   else if(p==='/notifications/unread-count')data={unreadCount:0};
   else if(p==='/waitlist')data={items:[],total:0,page:1,limit:10};
   else data={items:[],total:0,page:1,limit:20};
   await route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(base+'/customer/saved');
  await expect(page.locator('.bb-customer-header')).toBeVisible();
  await page.evaluate(()=>{window.originalHeader=document.querySelector('.bb-customer-header');});
  let release;
  const gate=new Promise(resolve=>release=resolve);
  await context.route('**/src/components/chat/ChatInbox.jsx*',async route=>{await gate;await route.continue();});
  const nav=page.locator('.bb-customer-header__nav');
  await nav.locator('[href="/customer/messages"]').click();
  // The header must stay visible even while the destination module is blocked.
  await expect(page.locator('.bb-customer-header')).toBeVisible();
  expect(await page.evaluate(()=>document.querySelector('.bb-customer-header')===window.originalHeader)).toBe(true);
  release();
  await expect(page.locator('.gm-chat-page')).toBeVisible();
  for(const destination of ['/customer/saved','/customer/messages','/customer/saved']){
   await nav.locator(`[href="${destination}"]`).click();
   await expect(page).toHaveURL(new RegExp(destination+'$'));
   await expect(nav.locator(`[href="${destination}"]`)).toHaveAttribute('aria-current','page');
   expect(await page.evaluate(()=>document.querySelector('.bb-customer-header')===window.originalHeader)).toBe(true);
   await expect(page.locator('.bb-customer-shell')).toHaveCount(1);
  }
  await page.getByRole('button',{name:'Mở menu tài khoản Navigation test',exact:true}).click();
  await page.locator('#customer-account-panel a[href="/customer/messages"]').click();
  await expect(page.locator('#customer-account-panel')).toHaveCount(0);
  await expect(page.locator('.gm-chat-page')).toBeVisible();
  expect(await page.evaluate(()=>document.querySelector('.bb-customer-header')===window.originalHeader)).toBe(true);
  await page.getByRole('button',{name:'Mở menu tài khoản Navigation test',exact:true}).click();
  await page.locator('#customer-account-panel a[href="/customer/waitlist"]').click();
  const empty=page.locator('.bb-waitlist__empty');
  await expect(empty).toBeVisible();
  await expect(empty.getByRole('link')).toHaveAttribute('href','/explore');
  for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:1000});
   await expect(empty).toBeVisible();
   expect((await empty.boundingBox()).height).toBeGreaterThanOrEqual(300);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
   await page.screenshot({path:`.local/waitlist-ui/empty-${width}.png`,fullPage:true});
  }
  expect(errors).toEqual([]);
  console.log('PASS: customer header persists through delayed module loading, repeated navigation and account menu navigation');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
