const {chromium,expect}=require('@playwright/test'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const dir=path.resolve('.local/luxury-home');fs.mkdirSync(dir,{recursive:true});
 for(const mode of ['GUEST','CUSTOMER','SALON','PLATFORM']){
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),sessionId=randomUUID(),userId=randomUUID(),businessId=randomUUID(),errors=[],writes=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',req=>{const url=new URL(req.url());if(url.pathname.startsWith('/api/v1/')&&req.method()!=='GET'&&!url.pathname.startsWith('/api/v1/auth/'))writes.push(url.pathname);});
  await context.route('**/api/v1/auth/**',async route=>{const p=new URL(route.request().url()).pathname;const data=p.endsWith('/refresh')?{accessToken:'fixture-only',sessionId}:{sessionId,workspace:mode,user:{id:userId,fullName:'Khách hàng thử giao diện',email:'fixture@example.invalid'},scopes:[{role:mode==='CUSTOMER'?'CUSTOMER':mode==='SALON'?'BUSINESS_OWNER':'PLATFORM_ADMIN',businessId:mode==='SALON'?businessId:null,branchId:null}]};await route.fulfill({status:mode==='GUEST'?401:200,contentType:'application/json',body:JSON.stringify(data)});});
  await context.route('**/api/v1/saved-services/status*',route=>{const ids=new URL(route.request().url()).searchParams.get('serviceIds').split(',');return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({items:ids.map(serviceId=>({serviceId,saved:false}))})});});
  await page.goto('http://127.0.0.1:5197/');await expect(page.locator('.gm-hero h1')).toContainText('Một chút');
  const header=page.locator('.bb-public-header');await expect(page.locator('.bb-home-category').first()).toBeVisible();await expect(page.locator('.bb-home-establishment-card').first()).toBeVisible();await expect(page.locator('.gm-offer').first()).toBeVisible();await expect(page.locator('.gm-review').first()).toBeVisible();
  await expect(page.locator('.gm-wellness-hero__background img')).toHaveJSProperty('complete',true);expect(await page.locator('.gm-wellness-hero__background img').evaluate(el=>el.naturalWidth>0)).toBe(true);
  expect(await header.evaluate(el=>getComputedStyle(el).position)).toBe('fixed');
  expect(await header.locator('.bb-public-cta').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgb(41, 38, 37)');
  await expect(header.getByRole('navigation',{name:'Điều hướng chính'}).getByRole('link',{name:'Ưu đãi',exact:true})).toHaveAttribute('href','/#offers');
  if(mode==='CUSTOMER'){await header.getByRole('button',{name:'Tài khoản',exact:true}).click();await expect(header.getByRole('link',{name:/Lịch hẹn của tôi/})).toHaveAttribute('href','/customer/bookings');await page.keyboard.press('Escape');}
  else await expect(header.getByRole('link',{name:mode==='GUEST'?'Đăng nhập':'Vào hệ thống',exact:true})).toHaveAttribute('href',mode==='GUEST'?'/login':mode==='SALON'?'/salon':'/admin');
  for(const width of mode==='GUEST'?[1440,1024,820,390,320]:[390]){
   await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await header.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);expect(await page.locator('.bb-home-establishment-card__rating').evaluateAll(nodes=>nodes.every(el=>{const r=el.getBoundingClientRect(),c=el.closest('.bb-home-establishment-card').getBoundingClientRect();return r.top>=c.top&&r.bottom<=c.bottom+2;}))).toBe(true);
   if(mode==='GUEST'){
    const search=page.locator('.gm-search');await search.scrollIntoViewIfNeeded();
    await expect(header).toBeInViewport();expect(await header.evaluate(el=>Math.abs(el.getBoundingClientRect().top)<1)).toBe(true);
    for(const triggerId of ['home-category','home-area']){
     const trigger=page.locator('#'+triggerId);await trigger.scrollIntoViewIfNeeded();const before=await page.evaluate(()=>scrollY);await trigger.click();const dialog=page.locator('#'+triggerId+'-panel');await expect(dialog).toBeVisible();
     expect(Math.abs((await page.evaluate(()=>scrollY))-before)).toBeLessThan(5);expect(await dialog.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})).toBe(true);
     await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(trigger).toBeFocused();
    }
    await search.locator('summary').click();await expect(search.getByRole('spinbutton').first()).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await search.locator('summary').click();
   }
   if(mode==='GUEST'){for(const selector of ['.gm-hero','.gm-approach','#services','#salons','.gm-services-band','.gm-campaign','#offers','#how-it-works','.gm-testimonials','.gm-partner','.gm-footer']){const section=page.locator(selector);await section.scrollIntoViewIfNeeded();await section.locator('img[loading="lazy"]').evaluateAll(images=>images.forEach(img=>{img.loading='eager';}));await page.waitForTimeout(150);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);if(width===1440||width===390)await page.screenshot({path:path.join(dir,`${width}-${selector.replace(/[^a-z]/gi,'')}.png`)});}}
  }
  await page.setViewportSize({width:390,height:844});await header.getByRole('button',{name:'Mở menu',exact:true}).click();const mobile=page.getByRole('navigation',{name:'Điều hướng di động'});await expect(mobile).toBeVisible();await expect(mobile.locator('a[href="/#offers"]')).toHaveAttribute('href','/#offers');await page.keyboard.press('Escape');await expect(mobile).toHaveCount(0);
  if(mode==='GUEST'){
   await page.locator('.gm-search input[id="home-salon-search"]').fill('chăm sóc da');await page.locator('.gm-search').getByRole('button',{name:'Tìm kiếm',exact:true}).click();await expect(page).toHaveURL(/\/explore\?.*serviceQuery=/);
   await page.goto('http://127.0.0.1:5197/#offers');await expect(page.locator('#offers h2')).toBeInViewport();
   await page.emulateMedia({reducedMotion:'reduce'});expect(await page.locator('.gm-button').first().evaluate(el=>getComputedStyle(el).transitionDuration)).toBe('0s');
  }
  expect(errors).toEqual([]);expect(writes).toEqual([]);await context.close();
 }
 const context=await browser.newContext(),page=await context.newPage();let fail=true;
 await context.route('**/api/v1/**',async route=>{const u=new URL(route.request().url()),p=u.pathname;let status=fail?503:200,data={items:[],total:0,page:Number(u.searchParams.get('page')||1),limit:Number(u.searchParams.get('limit')||20)};if(p.endsWith('/auth/refresh')){status=401;data={message:'Guest'};}else if(p.endsWith('/promotions/public'))data={...data,pricing:'CANDIDATES_ONLY',serverNow:'2026-10-28T05:00:00.000Z'};await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});});
 await page.goto('http://127.0.0.1:5197/');await expect(page.locator('.gm-offers').getByRole('button',{name:'Tải lại',exact:true})).toBeVisible();fail=false;await page.locator('.gm-offers').getByRole('button',{name:'Tải lại',exact:true}).click();await expect(page.locator('.gm-offers')).toContainText('Chưa có ưu đãi đang hiệu lực');await page.reload();await expect(page.locator('#services')).toContainText('Chưa có nhóm dịch vụ');await expect(page.locator('#salons')).toContainText('Chưa có cơ sở phù hợp');await expect(page.locator('.gm-review')).toHaveCount(0);await expect(page.locator('.gm-offer')).toHaveCount(0);await context.close();
 console.log(JSON.stringify({status:'PASS',checks:['real public services, branches, promotions and reviews','guest/customer/owner/admin navigation','Charcoal CTA and complete editorial sections','search, hash navigation and mobile menu','1440/1024/820/390/320px without overflow','reduced motion; no DB or private mutations','empty data and API failure with retry'],screenshots:dir}));
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
