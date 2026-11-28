const {chromium,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
const base=process.env.LOCATION_TEST_URL||'http://127.0.0.1:5187';
// Every API is intercepted; this check never reaches the real backend/database.
const wards=[{id:randomUUID(),name:'Phường An Đông',code:'AN-DONG'},{id:randomUUID(),name:'Phường Bến Thành',code:'BEN-THANH'}];
const district={id:randomUUID(),name:'Quận 1',code:'Q1'};
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),requests=[],errors=[];
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/api/v1/**',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname.replace('/api/v1','');requests.push(url);
   let status=200,result;const pageNumber=Number(url.searchParams.get('page')||1),limit=Number(url.searchParams.get('limit')||20),envelope=(items,total=items.length)=>({items,total,page:pageNumber,limit});
   if(p==='/auth/refresh'){status=401;result={message:'Authentication required'};}
   else if(p==='/locations/wards')result=envelope(pageNumber===1?[wards[0]]:[wards[1]],41);
   else if(p==='/locations/districts')result=envelope(pageNumber===1?[district]:[],1);
   else if(p==='/services'||p==='/services/categories')result=envelope([]);
   else {status=501;result={message:'Unexpected browser-test request: '+p};}
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(base+'/explore');
  const area=page.getByRole('button',{name:'Khu vực TP.HCM',exact:true});await area.click();
  const dialog=page.getByRole('dialog',{name:'Chọn khu vực',exact:true});await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button',{name:/Phường An Đông/})).toBeVisible();await expect(dialog.getByRole('button',{name:/Quận 1/})).toBeVisible();
  await dialog.getByRole('button',{name:/Phường An Đông/}).click();await page.getByRole('button',{name:'Tìm kiếm',exact:true}).click();
  await expect(page).toHaveURL(new RegExp('wardId='+wards[0].id));expect(new URL(page.url()).searchParams.has('districtId')).toBe(false);
  await expect.poll(()=>requests.filter(url=>url.pathname.endsWith('/services')).some(url=>url.searchParams.get('wardId')===wards[0].id)).toBe(true);
  await area.click();await dialog.getByRole('button',{name:/Quận 1/}).click();await page.getByRole('button',{name:'Tìm kiếm',exact:true}).click();
  await expect(page).toHaveURL(new RegExp('districtId='+district.id));expect(new URL(page.url()).searchParams.has('wardId')).toBe(false);
  await area.click();await dialog.getByRole('button',{name:'Sau',exact:true}).click();await expect(dialog.getByRole('button',{name:/Phường Bến Thành/})).toBeVisible();await expect(dialog.getByRole('button',{name:/Quận 1/})).toHaveCount(0);
  await dialog.getByRole('button',{name:/Phường Bến Thành/}).click();await page.getByRole('button',{name:'Tìm kiếm',exact:true}).click();
  await expect(page).toHaveURL(new RegExp('wardId='+wards[1].id));
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(errors).toEqual([]);console.log('PASS: current ward and legacy district choices, URL/API filters, pagination and mobile layout.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
