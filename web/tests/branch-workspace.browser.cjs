const {chromium,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const fs=require('node:fs');

// Mocked API: this check never reads or writes real customer/business data.
const base=process.env.BRANCH_WORKSPACE_URL||'http://127.0.0.1:5187';
const businessId=randomUUID(),sessionId=randomUUID(),userId=randomUUID(),branchA=randomUUID(),branchB=randomUUID();
const business={id:businessId,name:'Beauty Studio',status:'APPROVED'};
const categoryRows=[{id:randomUUID(),businessId,name:'Chăm sóc tóc',slug:'hair-care'},{id:randomUUID(),businessId,name:'Chăm sóc móng',slug:'nail-care'},{id:randomUUID(),businessId,name:'Chăm sóc da',slug:'skin-care'}];
const branches=[{id:branchA,businessId,name:'Chi nhánh Quận 1',address:'18 Nguyễn Huệ',status:'APPROVED'},{id:branchB,businessId,name:'Chi nhánh Tân Phú',address:'24 Lũy Bán Bích',status:'APPROVED'}];
const pages=[['services','Dịch vụ'],['combos','Combo dịch vụ'],['staff','Chuyên viên'],['promotions','Khuyến mãi'],['reviews','Đánh giá'],['appointments','Lịch hẹn']];
const isData=url=>/^\/api\/v1\/(?:services\/branch|combos\/branch|staff\/branch|promotions|reviews\/manage|bookings\/by-branch)/.test(url.pathname);
let showDailyBookings=false;
let categoryResponseGate=null;
let showServiceCards=false;
let hideVariants=false;
const serviceRows=[
  ['Chăm sóc móng chân','Ngâm chân, sửa dáng và làm sạch nhẹ; không bao gồm sơn gel.','160000',50,'ACTIVE',true],
  ['Nail mắt mèo ánh nhẹ','Hiệu ứng ánh từ trên nền màu, phù hợp móng ngắn hoặc vừa.','280000',90,'ACTIVE',true],
  ['Nail thạch trong','Lớp thạch trong mỏng, hoàn thiện bề mặt và dưỡng viền móng.','240000',75,'ACTIVE',true],
  ['Sơn gel và chăm sóc móng chuyên sâu theo yêu cầu của khách hàng','Dịch vụ nhiều bước với nội dung mô tả dài để kiểm tra cách hiển thị trên màn hình nhỏ.','999999999999.99',120,'ACTIVE',false],
  ['Gỡ gel và dưỡng móng','','80000',30,'INACTIVE',false],
  ['Chăm sóc móng cơ bản','Làm sạch và tạo dáng móng.','120000',40,'ACTIVE',true],
].map(([name,description,price,durationMinutes,status,isBookable])=>({id:randomUUID(),businessId,branchId:branchB,categoryId:categoryRows[0].id,name,description,price,durationMinutes,status,isBookable}));
const variantRows=[{id:randomUUID(),serviceId:serviceRows[0].id,code:'EXTENDED',name:'Chăm sóc kỹ hơn',price:'240000',durationMinutes:65,active:true}];
const dailyBookings=day=>[
  ['09:00','10:00','Linh Nguyễn','Chăm sóc tóc','CONFIRMED','Chuyên viên Mai',branchA],
  ['09:30','10:15','An Trần','Gội đầu thư giãn','PENDING','Chuyên viên Hân',branchB],
  ['09:30','10:00','Minh Lê','Tạo kiểu tóc','CHECKED_IN','Chuyên viên Mai',branchA],
].map(([start,end,name,service,status,staffName,staffId])=>({id:randomUUID(),businessId,branchId:branchB,branch:{id:branchB,businessId,name:branches[1].name,business:{id:businessId}},status,startAt:`${day}T${start}:00+07:00`,endAt:`${day}T${end}:00+07:00`,contact:{name},items:[{id:randomUUID(),staffId,staff:{name:staffName},serviceNameSnapshot:service,startAt:`${day}T${start}:00+07:00`,endAt:`${day}T${end}:00+07:00`}]}));

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
    page.setDefaultTimeout(10000);
    await page.route('**/src/pages/Salon/SalonCombos.jsx*',async route=>{await new Promise(resolve=>setTimeout(resolve,250));await route.continue();});
    const errors=[],requests=[],unhandled=[],savedServices=[];page.on('pageerror',error=>errors.push(error.message));
    await context.route('**/api/v1/**',async route=>{
      const url=new URL(route.request().url()),pathname=url.pathname.replace('/api/v1','');requests.push(url);
      let body;
      if(pathname==='/auth/refresh')body={accessToken:'browser-test-only-token',sessionId};
      else if(pathname==='/auth/context')body={sessionId,workspace:'SALON',user:{id:userId,fullName:'Chủ doanh nghiệp',email:'owner@example.test'},scopes:[{role:'BUSINESS_OWNER',businessId,branchId:null}]};
      else if(pathname==='/business/mine')body={items:[business],total:1,page:1,limit:20};
      else if(pathname===`/business/${businessId}`)body=business;
      else if(pathname===`/branches/business/${businessId}/manage`)body={items:branches,total:2,page:1,limit:100};
      else if(branches.some(branch=>pathname===`/branches/${branch.id}/manage`))body=branches.find(branch=>pathname.includes(branch.id));
      else if(pathname==='/notifications/unread-count')body={unreadCount:0};
      else if(pathname==='/notifications')body={items:[],total:0,unreadCount:0,page:1,limit:20};
      else if(pathname===`/services/branch/${branchB}`&&route.request().method()==='POST'){const payload=route.request().postDataJSON();savedServices.push(payload);body={id:randomUUID(),businessId,branchId:branchB,...payload};}
      else if(isData(url)){const items=showServiceCards&&pathname===`/services/branch/${branchB}/manage`?serviceRows:showDailyBookings&&pathname.startsWith('/bookings/by-branch/')?dailyBookings(url.searchParams.get('from').slice(0,10)):[];body={items,total:items.length,page:1,limit:20,...(pathname==='/reviews/manage'?{metrics:{reviewCount:0,overallRatingAverage:null,ratedUnitCount:0,unitRatingAverage:null}}:{})};}
      else if(pathname===`/services/categories/business/${businessId}/${categoryRows[0].id}`)body=categoryRows[0];
      else if(pathname===`/services/${serviceRows[0].id}/manage`)body=serviceRows[0];
      else if(pathname===`/services/${serviceRows[0].id}/variants/manage`){const items=hideVariants?[]:variantRows;body={items,total:items.length,page:1,limit:20};}
      else if(pathname===`/services/categories/business/${businessId}`&&route.request().method()==='POST'){const payload=route.request().postDataJSON();const created={id:randomUUID(),businessId,...payload};categoryRows.push(created);body=created;}
      else if(pathname===`/services/categories/business/${businessId}/manage`){await new Promise(resolve=>setTimeout(resolve,200));if(categoryResponseGate)await categoryResponseGate;const search=(url.searchParams.get('search')||'').toLocaleLowerCase('vi'),items=categoryRows.filter(item=>item.name.toLocaleLowerCase('vi').includes(search)||item.slug.includes(search));body={items,total:items.length,page:1,limit:20};}
      else{unhandled.push(pathname);return route.fulfill({status:501,contentType:'application/json',body:JSON.stringify({message:'Unexpected browser-test request'})});}
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
    });
    await page.goto(`${base}/salon/services?businessId=${businessId}`);
    const picker=page.getByRole('combobox',{name:'Chọn chi nhánh quản lý',exact:true});
    await expect(picker).toBeEnabled();
    await page.evaluate(()=>{
      window.__workspaceFrames=[];window.__workspaceMonitoring=true;
      const sample=()=>{if(!window.__workspaceMonitoring)return;if(window.innerWidth===1440){const sidebar=document.querySelector('.bb-app-sidebar'),header=document.querySelector('.bb-app-shell>div>header'),main=document.querySelector('#main-content');window.__workspaceFrames.push({sidebar:Boolean(sidebar?.getClientRects().length),header:Boolean(header?.getClientRects().length),left:main?.getBoundingClientRect().left,width:main?.getBoundingClientRect().width});}requestAnimationFrame(sample);};requestAnimationFrame(sample);
    });
    for(const [route,label] of pages){
      expect(new URL(await page.getByRole('link',{name:label,exact:true}).getAttribute('href'),base).searchParams.get('businessId')).toBe(businessId);
      await page.getByRole('link',{name:label,exact:true}).click();
      await expect(page).toHaveURL(new RegExp(`/salon/${route}`));
      await expect(picker).toBeEnabled();
      await expect(page.getByRole('heading',{name:'Chọn chi nhánh để xem và quản lý',exact:true})).toBeVisible();
    }
    expect(requests.filter(isData)).toHaveLength(0);
    await picker.click();await expect(page.getByRole('option',{name:'Chọn chi nhánh',exact:true})).toHaveCount(0);await expect(page.getByRole('option')).toHaveCount(2);await page.getByRole('option',{name:branches[1].name,exact:true}).click();
    await expect(picker).toContainText(branches[1].name);
    await picker.click();await expect(page.getByRole('option',{name:'Chọn chi nhánh',exact:true})).toHaveCount(0);await picker.press('Escape');
    await expect(page.getByRole('tab',{name:'Danh sách',exact:true})).toBeVisible();
    const datePicker=page.getByLabel('Ngày xem lịch',{exact:true});await expect(page.locator('input[type="date"]')).toHaveCount(1);await expect(datePicker).toBeEnabled();
    const originalDay=await datePicker.inputValue(),nextDay=new Date(Date.parse(originalDay+'T00:00:00Z')+86400000).toISOString().slice(0,10);
    await datePicker.fill(nextDay);await expect.poll(()=>requests.filter(url=>url.pathname.startsWith('/api/v1/bookings/by-branch/')).at(-1)?.searchParams.get('from')?.slice(0,10)).toBe(nextDay);
    await expect(datePicker).toBeEnabled();await datePicker.fill(originalDay);await expect(datePicker).toBeEnabled();
    const shapes=[];
    for(const [route,label] of pages){
      const start=requests.length;
      await page.getByRole('link',{name:label,exact:true}).click();
      await expect(picker).toContainText(branches[1].name);
      await expect.poll(()=>requests.slice(start).filter(isData).length).toBeGreaterThan(0);
      for(const url of requests.slice(start).filter(isData))expect(url.pathname.includes(branchB)||url.searchParams.get('branchId')===branchB).toBe(true);
      const box=await page.locator('.bb-branch-workspace-scope').boundingBox();shapes.push({route,height:box.height,width:box.width});
      if(route==='services'){
        await page.getByRole('button',{name:'Thêm dịch vụ',exact:true}).click();
        await expect(picker).toBeDisabled();
        const dialog=page.getByRole('dialog'),categorySearch=dialog.getByRole('textbox',{name:'Danh mục dịch vụ',exact:true}),serviceName=dialog.getByLabel('Tên dịch vụ',{exact:false});
        await expect(categorySearch).toBeEnabled();await serviceName.fill('Dịch vụ đang soạn');
        await expect(dialog.locator('form')).toHaveCount(1);
        await expect(dialog.getByRole('combobox',{name:/^Danh mục/})).toHaveCount(0);
        await dialog.getByLabel('Giá cơ sở (VNĐ)',{exact:false}).fill('150000.50');
        await dialog.getByLabel('Thời lượng cơ sở (phút)',{exact:false}).fill('45');
        const durationBox=await dialog.getByLabel('Thời lượng cơ sở (phút)',{exact:false}).boundingBox(),searchBox=await categorySearch.boundingBox();
        expect(searchBox.y).toBeGreaterThanOrEqual(durationBox.y+durationBox.height);
        await expect(dialog.getByRole('region',{name:'Kết quả tìm danh mục',exact:true})).toHaveAttribute('aria-busy','false');
        await page.evaluate(()=>{
          window.__serviceFrames=[];window.__serviceMonitor=true;const form=document.querySelector('#branch-service-form');
          const sample=()=>{if(!window.__serviceMonitor)return;const dialog=document.querySelector('.bb-service-editor'),body=dialog.querySelector(':scope > .bb-scrollbar'),rect=dialog.getBoundingClientRect();window.__serviceFrames.push({sameForm:form.isConnected&&document.querySelector('#branch-service-form')===form,top:rect.top,height:rect.height,width:rect.width,formTop:form.getBoundingClientRect().top+body.scrollTop,searchWidth:dialog.querySelector('.bb-category-search__submit').getBoundingClientRect().width,inputWidth:dialog.querySelector('.bb-category-search__form input').getBoundingClientRect().width,saveDisabled:dialog.querySelector('footer button[type="submit"]').disabled,saveOpacity:getComputedStyle(dialog.querySelector('footer button[type="submit"]')).opacity});requestAnimationFrame(sample);};requestAnimationFrame(sample);
        });
        await categorySearch.fill('nail');await dialog.getByRole('button',{name:'Tìm',exact:true}).click();
        const results=dialog.getByRole('region',{name:'Kết quả tìm danh mục',exact:true});
        await expect(results.getByRole('button')).toHaveCount(1);await results.getByRole('button',{name:'Chọn danh mục Chăm sóc móng',exact:true}).click();
        await results.getByRole('button',{name:'Bỏ chọn danh mục Chăm sóc móng',exact:true}).click();
        await expect(results.getByRole('button',{name:'Chọn danh mục Chăm sóc móng',exact:true})).toHaveAttribute('aria-pressed','false');
        await expect(dialog.getByRole('status')).toContainText(['Chọn một danh mục cho dịch vụ.']);
        await dialog.getByRole('button',{name:'Thêm dịch vụ',exact:true}).click();
        await expect(dialog.getByRole('alert')).toContainText('Vui lòng chọn danh mục cho dịch vụ.');
        await expect(categorySearch).toBeFocused();
        await results.getByRole('button',{name:'Chọn danh mục Chăm sóc móng',exact:true}).click();
        await dialog.getByRole('button',{name:'Bỏ chọn danh mục',exact:true}).click();
        await expect(dialog.getByRole('button',{name:'Bỏ chọn danh mục',exact:true})).toHaveCount(0);
        await expect(serviceName).toHaveValue('Dịch vụ đang soạn');
        await results.getByRole('button',{name:'Chọn danh mục Chăm sóc móng',exact:true}).click();
        const resultsBox=await results.boundingBox(),nameBox=await serviceName.boundingBox();
        expect(resultsBox.y).toBeGreaterThanOrEqual(nameBox.y+nameBox.height);
        await serviceName.click();await expect(serviceName).toBeFocused();await expect(results).toBeVisible();
        await expect(dialog.getByText('Danh mục đã chọn:',{exact:false})).toContainText('Chăm sóc móng');await expect(serviceName).toHaveValue('Dịch vụ đang soạn');
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        await categorySearch.fill('NO_MATCH_CATEGORY');await categorySearch.press('Enter');
        await results.getByRole('button',{name:/Tạo danh mục “NO_MATCH_CATEGORY”/}).click();
        await expect(dialog.getByText('Danh mục đã chọn:',{exact:false})).toContainText('NO_MATCH_CATEGORY');
        categoryRows.pop();
        await dialog.getByRole('button',{name:'Xóa tìm kiếm',exact:true}).click();await expect(results.getByRole('button')).toHaveCount(3);await expect(categorySearch).toBeEnabled();await expect(serviceName).toHaveValue('Dịch vụ đang soạn');
        await categorySearch.fill('Chăm sóc tóc');await dialog.getByRole('button',{name:'Tìm',exact:true}).click();await expect(results.getByRole('button',{name:'Bỏ chọn danh mục Chăm sóc tóc',exact:true})).toHaveCount(1);await expect(results).toContainText('Chăm sóc tóc');
        const before=requests.filter(url=>url.pathname===`/api/v1/services/categories/business/${businessId}/manage`).length;
        await page.evaluate(()=>{window.__categoryRow=document.querySelector('.bb-category-search__items button');});
        let releaseCategories;categoryResponseGate=new Promise(resolve=>{releaseCategories=resolve;});
        await dialog.getByRole('button',{name:'Tìm',exact:true}).click();
        await expect(results).toHaveAttribute('aria-busy','true');
        await expect(dialog.getByRole('button',{name:'Thêm dịch vụ',exact:true})).toBeEnabled();
        await expect(dialog.getByRole('button',{name:'Thêm dịch vụ',exact:true})).toHaveCSS('opacity','1');
        await expect(results.getByRole('button')).toHaveCount(1);await expect(results).toContainText('Chăm sóc tóc');
        expect(await page.evaluate(()=>window.__categoryRow.isConnected&&document.querySelector('.bb-category-search__items button')===window.__categoryRow)).toBe(true);
        await expect(dialog.getByRole('button',{name:'Tìm',exact:true})).toBeFocused();
        releaseCategories();categoryResponseGate=null;
        await expect.poll(()=>requests.filter(url=>url.pathname===`/api/v1/services/categories/business/${businessId}/manage`).length).toBeGreaterThan(before);
        await expect(results).toHaveAttribute('aria-busy','false');
        await expect(results.getByRole('button')).toHaveCount(1);
        const stability=await page.evaluate(()=>{window.__serviceMonitor=false;return window.__serviceFrames;});
        expect(stability.length).toBeGreaterThan(0);expect(stability.every(frame=>frame.sameForm)).toBe(true);
        expect(stability.some(frame=>frame.saveDisabled)).toBe(true);
        expect(stability.at(-1).saveDisabled).toBe(false);expect(stability.at(-1).saveOpacity).toBe('1');
        for(const property of ['top','height','width','formTop','searchWidth','inputWidth'])expect(new Set(stability.map(frame=>Math.round(frame[property]))).size).toBe(1);
        await expect(results.getByRole('button',{name:'Bỏ chọn danh mục Chăm sóc tóc',exact:true})).toHaveAttribute('aria-pressed','true');
        const modalOutput=path.resolve(__dirname,'../.local/branch-workspace');fs.mkdirSync(modalOutput,{recursive:true});await page.screenshot({path:path.join(modalOutput,'service-search-stable.png'),fullPage:true});
        await page.setViewportSize({width:390,height:844});await expect(dialog).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.screenshot({path:path.join(modalOutput,'service-search-mobile.png'),fullPage:true});
        const mobileResultsBox=await results.boundingBox(),mobileNameBox=await serviceName.boundingBox();
        expect(mobileResultsBox.y).toBeGreaterThanOrEqual(mobileNameBox.y+mobileNameBox.height);
        await page.setViewportSize({width:1440,height:1000});
        expect(savedServices).toHaveLength(0);
        let releaseSaveSearch;categoryResponseGate=new Promise(resolve=>{releaseSaveSearch=resolve;});
        await dialog.getByRole('button',{name:'Tìm',exact:true}).click();
        await expect(results).toHaveAttribute('aria-busy','true');
        await dialog.getByRole('button',{name:'Thêm dịch vụ',exact:true}).click();
        await expect(dialog).toHaveCount(0);
        expect(savedServices).toEqual([{name:'Dịch vụ đang soạn',description:'',categoryId:categoryRows[0].id,price:'150000.50',durationMinutes:45,status:'ACTIVE',isBookable:true}]);
        releaseSaveSearch();categoryResponseGate=null;
        await expect(picker).toBeEnabled();
      }
      if(route==='combos'){
        showServiceCards=true;hideVariants=true;
        await page.getByRole('button',{name:'Tạo combo',exact:true}).first().click();
        const comboDialog=page.getByRole('dialog',{name:'Tạo combo dịch vụ',exact:true});
        await expect(comboDialog).toBeVisible();
        const comboSections=comboDialog.locator('.bb-combo-section');
        await expect(comboSections).toHaveCount(2);
        await expect(comboDialog.locator('.bb-combo-service-item')).toHaveCount(serviceRows.length);
        const pickerBox=await comboSections.nth(0).boundingBox(),sequenceBox=await comboSections.nth(1).boundingBox();
        expect(sequenceBox.y).toBeGreaterThanOrEqual(pickerBox.y+pickerBox.height);
        const firstService=await comboDialog.locator('.bb-combo-service-item').nth(0).boundingBox(),secondService=await comboDialog.locator('.bb-combo-service-item').nth(1).boundingBox();
        expect(secondService.y).toBeGreaterThan(firstService.y);expect(Math.round(secondService.width)).toBe(Math.round(firstService.width));
        await comboDialog.locator('.bb-combo-service-item').first().getByRole('button',{name:'Thêm',exact:true}).click();
        await expect(comboDialog.getByText('Dịch vụ này không có lựa chọn khác.',{exact:false})).toBeVisible();
        await expect(comboDialog.getByRole('button',{name:/^Đưa /})).toHaveCount(0);
        const comboSummary=comboDialog.locator('.bb-combo-summary');
        await expect(comboSummary).toContainText('160.000,00 ₫');await expect(comboSummary).toContainText('50 phút');await expect(comboSummary).toContainText('Chưa nhập');
        const comboPrice=comboDialog.getByLabel('Giá combo',{exact:false});await comboPrice.fill('100000');await expect(comboPrice).toHaveValue('100.000');
        await expect(comboSummary).toContainText('100.000,00 ₫');await expect(comboSummary).toContainText('60.000,00 ₫');
        await comboDialog.getByRole('button',{name:'Hủy',exact:true}).click();
        showServiceCards=false;hideVariants=false;
      }
    }
    expect(new Set(shapes.map(box=>box.height)).size).toBe(1);
    const frames=await page.evaluate(()=>{window.__workspaceMonitoring=false;return window.__workspaceFrames;});
    expect(frames.length).toBeGreaterThan(0);expect(frames.every(frame=>frame.sidebar&&frame.header)).toBe(true);
    expect(new Set(frames.map(frame=>frame.left)).size).toBe(1);expect(new Set(frames.map(frame=>frame.width)).size).toBe(1);
    expect(requests.filter(url=>url.pathname===`/api/v1/branches/business/${businessId}/manage`)).toHaveLength(1);
    const output=path.resolve(__dirname,'../.local/branch-workspace');fs.mkdirSync(output,{recursive:true});
    await expect(page.getByText('Phạm vi đang xem',{exact:true})).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'Chưa có lịch hẹn trong ngày',exact:true})).toBeVisible();
    expect((await page.locator('.bb-day-empty').boundingBox()).height).toBeLessThan(300);
    await expect(page.getByRole('region',{name:'Lưới thời gian lịch hẹn',exact:true})).toHaveCount(0);
    await page.screenshot({path:path.join(output,'day-empty.png'),fullPage:true});
    showDailyBookings=true;await page.getByRole('button',{name:'Làm mới lịch',exact:true}).click();
    await expect(page.locator('.bb-day-event')).toHaveCount(3);await expect(page.locator('.bb-day-view__staff-name')).toHaveCount(2);
    await expect(page.locator('.bb-day-view__controls')).toContainText('08:00 – 20:00');
    await page.getByRole('button',{name:'Hiện 24 giờ',exact:true}).click();await expect(page.locator('.bb-day-view__hours')).toContainText('00:00');
    await page.getByRole('button',{name:'Thu gọn giờ',exact:true}).click();await expect(page.locator('.bb-day-view__hours')).not.toContainText('00:00');
    await page.screenshot({path:path.join(output,'day-populated.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});await expect(page.getByRole('region',{name:'Lưới thời gian lịch một ngày',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await page.screenshot({path:path.join(output,'day-mobile.png'),fullPage:true});await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('button',{name:'Tuần',exact:true}).click();await expect(page.getByRole('region',{name:'Lưới thời gian lịch hẹn',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Tháng',exact:true}).click();await expect(page.locator('.bb-day-view')).toHaveCount(0);
    await page.getByRole('link',{name:'Chuyên viên',exact:true}).click();await expect(page.getByRole('button',{name:'Thêm chuyên viên',exact:true})).toBeEnabled();
    await page.screenshot({path:path.join(output,'desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await expect(picker).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await page.screenshot({path:path.join(output,'mobile.png'),fullPage:true});
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('link',{name:'Thông báo',exact:true}).click();
    await expect(page.getByText('Thông báo tài khoản',{exact:true})).toBeVisible();
    await expect(picker).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'Không có thông báo',exact:true})).toBeVisible();
    showServiceCards=true;
    await page.getByRole('link',{name:'Dịch vụ',exact:true}).click();await expect(picker).toContainText(branches[1].name);
    const serviceCards=page.getByRole('article');await expect(serviceCards).toHaveCount(6);
    await serviceCards.first().scrollIntoViewIfNeeded();
    expect((await serviceCards.first().boundingBox()).height).toBeLessThan(360);
    await page.screenshot({path:path.join(output,'service-cards-desktop.png'),fullPage:true});
    await page.getByRole('button',{name:'Xem dạng bảng',exact:true}).click();
    await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(6);
    await page.getByRole('button',{name:'Xem dạng thẻ',exact:true}).click();
    await serviceCards.first().getByRole('button',{name:'Sửa',exact:true}).click();
    await expect(page.getByRole('dialog').getByLabel('Tên dịch vụ',{exact:false})).toHaveValue(serviceRows[0].name);
    await expect(page.getByRole('dialog').getByRole('region',{name:'Kết quả tìm danh mục',exact:true})).toHaveAttribute('aria-busy','false');
    await page.getByRole('dialog').getByRole('button',{name:'Hủy',exact:true}).click();
    await page.setViewportSize({width:390,height:844});await serviceCards.first().scrollIntoViewIfNeeded();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await page.screenshot({path:path.join(output,'service-cards-mobile.png'),fullPage:true});
    await page.setViewportSize({width:1440,height:1000});
    await serviceCards.first().getByRole('button',{name:'Chi tiết',exact:true}).click();
    const serviceDetail=page.getByRole('dialog',{name:serviceRows[0].name,exact:true});
    await expect(serviceDetail.getByText('Chăm sóc kỹ hơn',{exact:true})).toBeVisible();
    await expect(serviceDetail).not.toContainText('EXTENDED');
    await expect(serviceDetail.getByRole('button',{name:'Trang lựa chọn trước',exact:true})).toHaveCount(0);
    await expect(serviceDetail.getByRole('button',{name:'Ảnh giới thiệu',exact:true})).toBeVisible();
    await page.screenshot({path:path.join(output,'service-detail-desktop.png'),fullPage:true});
    await serviceDetail.getByRole('button',{name:'Sửa lựa chọn',exact:true}).click();
    await expect(serviceDetail.getByLabel('Mã lựa chọn',{exact:false})).toHaveValue('EXTENDED');
    await serviceDetail.getByRole('button',{name:'Hủy lựa chọn',exact:true}).click();
    await expect(serviceDetail).not.toContainText('EXTENDED');
    await page.setViewportSize({width:390,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await page.screenshot({path:path.join(output,'service-detail-mobile.png'),fullPage:true});
    await serviceDetail.getByRole('button',{name:'Sửa dịch vụ',exact:true}).click();
    await expect(page.getByRole('dialog').getByLabel('Tên dịch vụ',{exact:false})).toHaveValue(serviceRows[0].name);
    await expect(page.getByRole('dialog').getByRole('region',{name:'Kết quả tìm danh mục',exact:true})).toHaveAttribute('aria-busy','false');
    await page.getByRole('dialog').getByRole('button',{name:'Hủy',exact:true}).click();
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('button',{name:'Bỏ chọn',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Chọn chi nhánh để xem và quản lý',exact:true})).toBeVisible();
    expect(errors).toEqual([]);expect(unhandled).toEqual([]);
    process.stdout.write(JSON.stringify({status:'PASS',checks:['No branch data loads before selection','Shared selection across all six pages','All requests match selected branch','Picker locked while editing','Consistent scope bar dimensions','Shell stays visible during cold lazy route loads','Main position and width stay stable across navigation','Branch directory loads only once across page changes','Category search preserves form DOM and modal position during delayed requests','Category results stay inline without covering the name input on desktop and mobile','Removed appointment statistics','Compact empty daily view','Daily appointments grouped by staff with 24-hour toggle','Daily/week/month switching works','Daily grid fits mobile viewport','Notifications remain account-wide','Clear selection hides data'],sampledFrames:frames.length,shapes,screenshots:output},null,2)+'\n');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
