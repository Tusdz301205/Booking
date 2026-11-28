const {chromium,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
const base=process.env.BRANCH_CHANGE_TEST_URL||'http://127.0.0.1:5191';
// Every API is intercepted. This suite never contacts the application database.
const businessId=randomUUID(),branchId=randomUUID(),provinceId=randomUUID(),wardId=randomUUID(),mediaId=randomUUID(),sessionId=randomUUID();
const business={id:businessId,name:'Beauty Studio',status:'APPROVED'};
const branch={id:branchId,businessId,name:'Chi nhánh Bến Thành',address:'18 Nguyễn Huệ',contactPhone:'0901234567',description:'Thông tin hiện hành',wardId,districtId:null,registrationType:'BUSINESS_LOCATION',status:'APPROVED',ward:{id:wardId,name:'Phường Bến Thành',provinceId,province:{id:provinceId,name:'TP. Hồ Chí Minh'}}};
const before={address:branch.address,wardId,districtId:null,registrationType:branch.registrationType},pdf=Buffer.from('%PDF-1.7\nTest only PDF\n');
const evidence={id:mediaId,businessId,branchId,purpose:'LEGAL_DOCUMENT',visibility:'PRIVATE',mimeType:'application/pdf',sizeBytes:pdf.length};
const request=(patch={})=>({id:randomUUID(),branchId,status:'PENDING',version:0,mediaId,submittedAt:new Date().toISOString(),baseSnapshot:{...before},proposedSnapshot:{...before,address:'22 Lê Lợi'},reason:'Chuyển địa điểm',branch:{...branch,business},impact:{changesLocation:true,activeBookings:0,legacyBookingsRequiringSnapshot:0,items:[],total:0,truncated:false},...patch});
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true}),errors=[];
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),userId=randomUUID(),writes=[];let rows=[];
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/api/v1/**',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname.replace('/api/v1',''),method=req.method();let result,status=200;
   if(p==='/auth/refresh')result={accessToken:'test-only',sessionId};
   else if(p==='/auth/context')result={sessionId,workspace:'SALON',user:{id:userId,fullName:'Chủ doanh nghiệp'},scopes:[{role:'BUSINESS_OWNER',businessId,branchId:null}]};
   else if(p==='/business/mine')result={items:[business],total:1,page:1,limit:20};
   else if(p==='/business/'+businessId)result=business;
   else if(p==='/branches/business/'+businessId+'/manage')result={items:[branch],total:1,page:1,limit:20};
   else if(p==='/branches/'+branchId+'/manage')result=branch;
   else if(p==='/business/'+businessId+'/documents')result={items:[],total:0,page:1,limit:20};
   else if(p==='/notifications/unread-count')result={unreadCount:0};
   else if(p==='/locations/provinces')result={items:[{id:provinceId,name:'TP. Hồ Chí Minh'}],total:1,page:1,limit:100};
   else if(p==='/locations/wards')result={items:[branch.ward],total:1,page:1,limit:100};
   else if(p==='/branches/'+branchId&&method==='PATCH'){writes.push({p,body:req.postDataJSON()});Object.assign(branch,req.postDataJSON());result=branch;}
   else if(p==='/branches/'+branchId+'/change-requests'&&method==='GET')result={items:rows,total:rows.length,page:1,limit:5};
   else if(p==='/media/upload'){expect(req.postData().includes(branchId)).toBe(true);expect(req.postData().includes(businessId)).toBe(true);result=evidence;}
   else if(p==='/branches/'+branchId+'/change-requests'&&method==='POST'){const body=req.postDataJSON();writes.push({p,body});rows=[request({proposedSnapshot:{address:body.address,wardId:body.wardId,districtId:body.districtId,registrationType:body.registrationType},reason:body.reason})];result=rows[0];status=201;}
   else if(p.endsWith('/withdraw')){writes.push({p,body:req.postDataJSON()});rows[0].status='WITHDRAWN';rows[0].version++;result=rows[0];}
   else if(p==='/media/'+mediaId)result=evidence;
   else if(p==='/media/'+mediaId+'/content')return route.fulfill({status:200,contentType:'application/pdf',body:pdf});
   else{status=501;result={message:'Unexpected test request '+p};}
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(base+'/salon/profile?businessId='+businessId);await expect(page.getByRole('heading',{name:branch.name,exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Chỉnh sửa',exact:true}).click();let dialog=page.getByRole('dialog');await expect(dialog.getByLabel('Địa chỉ chi tiết',{exact:false})).toHaveCount(0);
  await dialog.getByLabel('Số điện thoại liên hệ',{exact:false}).fill('0909999999');await dialog.getByRole('button',{name:'Lưu thông tin liên hệ',exact:true}).click();await expect(dialog).toHaveCount(0);
  expect(writes[0].body).toEqual({name:branch.name,contactPhone:'0909999999',description:branch.description});
  await page.getByRole('button',{name:'Đề nghị thay đổi',exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Tạo đề nghị',exact:true}).click();
  await dialog.getByLabel('Địa chỉ đề nghị',{exact:false}).fill('22 Lê Lợi');await dialog.getByLabel('Lý do thay đổi',{exact:true}).fill('Chuyển địa điểm');
  await dialog.locator('input[type="file"]').setInputFiles({name:'xac-minh.pdf',mimeType:'application/pdf',buffer:pdf});await expect(dialog.getByRole('button',{name:'Gửi đề nghị thay đổi',exact:true})).toBeEnabled();
  await dialog.getByRole('button',{name:'Gửi đề nghị thay đổi',exact:true}).click();await expect(dialog.getByText('Chờ xét duyệt',{exact:true})).toBeVisible();
  expect(branch.address).toBe(before.address);expect(branch.status).toBe('APPROVED');expect(writes[1].body).toEqual({address:'22 Lê Lợi',wardId,districtId:null,registrationType:'BUSINESS_LOCATION',reason:'Chuyển địa điểm',mediaId});
  await dialog.getByRole('button',{name:'Kiểm tra PDF',exact:true}).click();await expect(dialog.getByRole('link',{name:'Mở PDF đã xác minh',exact:true})).toHaveAttribute('href',/^blob:/);
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await dialog.getByRole('button',{name:'Rút đề nghị',exact:true}).click();await dialog.getByRole('button',{name:'Xác nhận rút đề nghị',exact:true}).click();await expect(dialog.getByText('Đã rút',{exact:true})).toBeVisible();expect(writes[2].body).toEqual({expectedVersion:0});expect(branch.address).toBe(before.address);
  await context.close();

  const admin=await browser.newContext({viewport:{width:1440,height:1000}}),ap=await admin.newPage(),adminId=randomUUID(),adminWrites=[];let failDetailId=null,detailGate=null,gateStarted=false;
  const active=request({impact:{changesLocation:true,activeBookings:1,legacyBookingsRequiringSnapshot:0,items:[{id:randomUUID(),bookingCode:'BB-TEST',status:'CONFIRMED',startAt:'2050-01-03T02:00:00Z'}],total:1,truncated:false}}),legacy=request({branch:{...branch,name:'Chi nhánh có lịch cũ',business},impact:{changesLocation:true,activeBookings:0,legacyBookingsRequiringSnapshot:3,items:[],total:0,truncated:false}}),typeOnly=request({branch:{...branch,name:'Chi nhánh đổi hình thức',business},proposedSnapshot:{...before,registrationType:'ENTERPRISE_BRANCH'},impact:{changesLocation:false,activeBookings:5,legacyBookingsRequiringSnapshot:3,items:[],total:5,truncated:false}}),safe=request({branch:{...branch,name:'Chi nhánh không có lịch ảnh hưởng',business}}),stale=request({branch:{...branch,name:'Chi nhánh phản hồi trễ',business},reason:'NỘI DUNG PHẢN HỒI TRỄ'}),adminRows=[active,legacy,typeOnly,safe,stale];
  ap.setDefaultTimeout(10000);ap.on('pageerror',error=>errors.push(error.message));
  await admin.route('**/api/v1/**',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname.replace('/api/v1','');let result,status=200;
   if(p==='/auth/refresh')result={accessToken:'test-admin-only',sessionId};
   else if(p==='/auth/context')result={sessionId,workspace:'PLATFORM',user:{id:adminId,fullName:'Admin kiểm thử'},scopes:[{role:'PLATFORM_ADMIN',businessId:null,branchId:null}]};
   else if(p==='/notifications/unread-count')result={unreadCount:0};
   else if(p==='/admin/branch-change-requests'){const items=adminRows.filter(row=>row.status===url.searchParams.get('status'));result={items,total:items.length,page:1,limit:20};}
   else if(p.startsWith('/admin/branch-change-requests/')){const row=adminRows.find(item=>p.includes(item.id));if(p.endsWith('/review')){const body=req.postDataJSON();adminWrites.push({id:row.id,...body});expect(body.expectedVersion).toBe(row.version);row.status=body.decision==='APPROVE'?'APPROVED':'REJECTED';row.version++;row.reviewNote=body.note||null;row.reviewedAt=new Date().toISOString();if(row.id===safe.id)failDetailId=safe.id;result=row;}else{if(row.id===stale.id&&detailGate){gateStarted=true;await detailGate;}if(failDetailId===row.id){failDetailId=null;status=500;result={message:'Test only reload failed'};}else result=row;}}
   else if(p==='/media/'+mediaId)result=evidence;
   else if(p==='/media/'+mediaId+'/content')return route.fulfill({status:200,contentType:'application/pdf',body:pdf});
   else{status=501;result={message:'Unexpected admin test request '+p};}
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
  });
  await ap.goto(base+'/admin/salons?view=branch-changes');await expect(ap.getByRole('heading',{name:'Thay đổi chi nhánh',exact:true})).toBeVisible();
  const open=async name=>{await ap.getByRole('article').filter({has:ap.getByRole('heading',{name,exact:true})}).getByRole('button',{name:'Xem đề nghị',exact:true}).click();return ap.getByRole('dialog');};
  let review=await open(branch.name);await expect(review.getByRole('button',{name:'Duyệt và áp dụng',exact:true})).toBeDisabled();await expect(review.getByText('Còn 1 lịch hẹn bị ảnh hưởng.',{exact:false})).toBeVisible();
  await review.getByRole('checkbox').check();await review.getByRole('button',{name:'Từ chối đề nghị',exact:true}).click();await expect(review.getByRole('alert')).toContainText('Nhập lý do từ chối');expect(adminWrites).toHaveLength(0);
  await review.getByLabel('Ghi chú xét duyệt',{exact:false}).fill('Chờ cơ sở xử lý lịch hiện tại');await review.getByRole('button',{name:'Từ chối đề nghị',exact:true}).click();await expect(review.getByText('Bị từ chối',{exact:true})).toBeVisible();await review.getByRole('button',{name:'Đóng',exact:true}).last().click();
  review=await open('Chi nhánh có lịch cũ');await expect(review.getByRole('button',{name:'Duyệt và áp dụng',exact:true})).toBeDisabled();await expect(review.getByText('3 lịch cũ chưa có bản lưu địa điểm.',{exact:false})).toBeVisible();await review.getByRole('button',{name:'Đóng',exact:true}).last().click();
  review=await open('Chi nhánh đổi hình thức');await expect(review.getByRole('button',{name:'Duyệt và áp dụng',exact:true})).toBeEnabled();await review.getByRole('checkbox').check();await review.getByRole('button',{name:'Duyệt và áp dụng',exact:true}).click();await expect(review.getByText('Đã áp dụng',{exact:true})).toBeVisible();await review.getByRole('button',{name:'Đóng',exact:true}).last().click();
  review=await open('Chi nhánh không có lịch ảnh hưởng');await expect(review.getByRole('button',{name:'Duyệt và áp dụng',exact:true})).toBeEnabled();await review.getByRole('checkbox').check();await review.getByRole('button',{name:'Duyệt và áp dụng',exact:true}).click();await expect(review.getByRole('alert')).toContainText('Chưa thể xử lý yêu cầu');await expect(review.getByRole('button',{name:'Duyệt và áp dụng',exact:true})).toHaveCount(0);expect(adminWrites).toHaveLength(3);await review.getByRole('button',{name:'Thử lại',exact:true}).click();await expect(review.getByText('Đã áp dụng',{exact:true})).toBeVisible();
  await ap.setViewportSize({width:390,height:844});expect(await ap.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(adminWrites.map(write=>write.decision)).toEqual(['REJECT','APPROVE','APPROVE']);await review.getByRole('button',{name:'Đóng',exact:true}).last().click();let releaseDetail;detailGate=new Promise(resolve=>releaseDetail=resolve);await open('Chi nhánh phản hồi trễ');await expect.poll(()=>gateStarted).toBe(true);await ap.evaluate(async()=>{const {useAuthStore}=await import('/src/store/authStore.js');const state=useAuthStore.getState();useAuthStore.setState({user:{...state.user,scopes:[],roles:[],permissions:[]}});});const response=ap.waitForResponse(url=>url.url().includes(stale.id));releaseDetail();await response;await ap.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await expect(ap.getByText('NỘI DUNG PHẢN HỒI TRỄ',{exact:false})).toHaveCount(0);expect(adminWrites).toHaveLength(3);expect(errors).toEqual([]);
  console.log('PASS branch changes: owner contact-only PATCH, private PDF and request/withdraw, approved live info preserved, admin impact/legacy gates, rejection and apply with expectedVersion, failed post-commit reload blocks repeat review, stale permission reply discarded, responsive layout');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
