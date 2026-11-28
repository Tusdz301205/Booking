const {chromium,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
const base=process.env.AUDIT_WEB_URL||'http://127.0.0.1:5187';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),userId=randomUUID(),sessionId=randomUUID(),writes=[],errors=[];
  const make=(name,patch={})=>({id:randomUUID(),eventType:'BUSINESS_REVIEWED',title:name,body:'Hồ sơ đã có kết quả xét duyệt.',status:'FAILED',attempts:8,createdAt:'2026-10-01T02:00:00.000Z',updatedAt:'2026-10-01T02:00:00.000Z',recipient:{fullName:'Chủ cơ sở kiểm thử',email:'owner@example.invalid'},target:{kind:'BUSINESS',id:randomUUID(),name:'Beauty Studio',status:'APPROVED'},eligible:true,blockedReason:null,...patch});
  const first=make('Hồ sơ cần gửi lại'),invalid=make('Sự kiện không hợp lệ',{attempts:1,eligible:false,blockedReason:'NOT_EXHAUSTED'}),lost=make('Sự kiện mất phản hồi'),stale=make('NỘI DUNG PHẢN HỒI TRỄ'),rows=[first,invalid];
  let gate=null,gateStarted=false;
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/api/v1/**',async route=>{
   const request=route.request(),url=new URL(request.url()),path=url.pathname.replace('/api/v1','');let body,status=200;
   if(path==='/auth/refresh')body={accessToken:'test-admin',sessionId};
   else if(path==='/auth/context')body={sessionId,workspace:'PLATFORM',user:{id:userId,fullName:'Admin kiểm thử'},scopes:[{role:'PLATFORM_ADMIN',businessId:null,branchId:null}]};
   else if(path==='/notifications/unread-count')body={unreadCount:0};
   else if(path==='/notifications')body={items:[],total:0,unreadCount:0,page:1,limit:20};
   else if(path==='/admin/notification-outbox'){const items=rows.filter(row=>row.status==='FAILED');body={items,total:items.length,page:1,limit:20};}
   else if(path.startsWith('/admin/notification-outbox/')){
    const row=rows.find(row=>path.includes(row.id));expect(row).toBeTruthy();
    if(path.endsWith('/requeue')){const supplied=request.postDataJSON();writes.push({id:row.id,...supplied});expect(supplied).toEqual({expectedAttempts:row.attempts,expectedUpdatedAt:row.updatedAt,reason:'Đã xử lý nguyên nhân'});row.status='PENDING';row.eligible=false;row.blockedReason='NOT_FAILED';row.updatedAt='2026-10-27T03:00:00.000Z';body={id:row.id,status:'PENDING',attempts:8,additionalAttempts:1,updatedAt:row.updatedAt};if(row.id===lost.id){status=503;body={message:'TEST ONLY response unavailable'};}}
    else{if(row.id===stale.id&&gate){gateStarted=true;await gate;}body=row;}
   }else{status=501;body={message:'Unexpected mock request '+path};}
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto(base+'/admin/notifications');await expect(page.getByRole('heading',{name:'Thông báo',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Gửi thất bại',exact:true}).click();await expect(page.getByRole('heading',{name:'Thông báo gửi thất bại',exact:true})).toBeVisible();
  const open=async title=>{await page.getByText(title,{exact:true}).locator('..').locator('..').getByRole('button',{name:'Xem xét',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();};
  await open(first.title);let dialog=page.getByRole('dialog'),submit=dialog.getByRole('button',{name:'Xác nhận thêm 1 lượt',exact:true});await expect(submit).toBeDisabled();await expect(dialog.getByText(/owner@example.invalid/)).toBeVisible();await expect(dialog.getByText('Beauty Studio · Đã duyệt',{exact:true})).toBeVisible();
  await dialog.getByLabel('Lý do khôi phục',{exact:false}).fill('Đã xử lý nguyên nhân');await expect(submit).toBeDisabled();await dialog.getByRole('checkbox').check();await expect(submit).toBeEnabled();
  await submit.evaluate(button=>{button.click();button.click();});await expect(dialog.getByText(/Đã đưa vào hàng chờ một lượt bổ sung/)).toBeVisible();expect(writes).toHaveLength(1);await expect(submit).toBeDisabled();
  await dialog.getByRole('button',{name:'Đóng',exact:true}).last().click();await open(invalid.title);dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Xác nhận thêm 1 lượt',exact:true})).toBeDisabled();await expect(dialog.getByText(/Sự kiện dừng trước giới hạn thử/)).toBeVisible();
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await dialog.getByRole('button',{name:'Đóng',exact:true}).last().click();
  rows.push(lost);await page.getByRole('button',{name:'Tải lại danh sách',exact:true}).click();await open(lost.title);dialog=page.getByRole('dialog');await dialog.getByLabel('Lý do khôi phục',{exact:false}).fill('Đã xử lý nguyên nhân');await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Xác nhận thêm 1 lượt',exact:true}).click();await expect(dialog.getByText(/Chưa xác minh được kết quả/)).toBeVisible();await expect(dialog.getByRole('button',{name:'Xác nhận thêm 1 lượt',exact:true})).toBeDisabled();expect(writes).toHaveLength(2);await dialog.getByRole('button',{name:'Đóng',exact:true}).last().click();
  rows.push(stale);await page.getByRole('button',{name:'Tải lại danh sách',exact:true}).click();let release;gate=new Promise(resolve=>release=resolve);await open(stale.title);await expect.poll(()=>gateStarted).toBe(true);
  await page.evaluate(async()=>{const {useAuthStore}=await import('/src/store/authStore.js');const state=useAuthStore.getState();useAuthStore.setState({user:{...state.user,scopes:[],roles:[],permissions:[]}});});release();await page.waitForTimeout(100);await expect(page.getByRole('dialog').getByText(stale.title,{exact:true})).toHaveCount(0);expect(writes).toHaveLength(2);expect(errors).toEqual([]);
  await context.close();
  const customer=await browser.newContext(),cp=await customer.newPage();let adminReads=0;
  await customer.route('**/api/v1/**',async route=>{const path=new URL(route.request().url()).pathname;let body;if(path.endsWith('/auth/refresh'))body={accessToken:'test-customer',sessionId};else if(path.endsWith('/auth/context'))body={sessionId,workspace:'CUSTOMER',user:{id:userId,fullName:'Khách kiểm thử'},scopes:[{role:'CUSTOMER',businessId:null,branchId:null}]};else if(path.includes('/admin/notification-outbox')){adminReads++;body={};}else if(path.endsWith('/unread-count'))body={unreadCount:0};else body={items:[],total:0,unreadCount:0,page:1,limit:20};await route.fulfill({contentType:'application/json',body:JSON.stringify(body)});});
  await cp.goto(base+'/customer/notifications');await expect(cp.getByRole('heading',{name:'Thông báo',exact:true})).toBeVisible();await expect(cp.getByRole('button',{name:'Gửi thất bại',exact:true})).toHaveCount(0);expect(adminReads).toBe(0);await customer.close();
  console.log('PASS outbox recovery UI: admin tabs, required reason/confirmation, one dispatch, ineligible rows, uncertain response fencing, stale authority, customer isolation,390px');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
