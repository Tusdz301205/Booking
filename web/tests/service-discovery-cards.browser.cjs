const {chromium,expect}=require('@playwright/test'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),branchId=randomUUID(),businessId=randomUUID(),categoryId=randomUUID(),errors=[],writes=[];
 const rows=['Ngâm chân thảo mộc','Chăm sóc da chuyên sâu','Massage cổ vai gáy'].map(name=>({id:randomUUID(),branchId,categoryId,name,price:'120000.00',durationMinutes:30}));let fail=true;
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/api/v1/**',async route=>{const req=route.request(),u=new URL(req.url()),p=u.pathname.replace('/api/v1','');let code=200,data={items:[],total:0,page:1,limit:Number(u.searchParams.get('limit')||20)};
  if(req.method()!=='GET'&&p!=='/auth/refresh')writes.push(p);
  if(p==='/auth/refresh'){code=401;data={message:'Guest'};}
  else if(p==='/services')data={items:rows,total:3,page:1,limit:12};
  else if(p===`/branches/${branchId}`)data={id:branchId,businessId,name:'Lá Êm Spa · Bình Thạnh',address:'123 Phan Văn Trị, Bình Thạnh, TP. Hồ Chí Minh',district:{name:'Bình Thạnh'}};
  else if(p===`/business/${businessId}/detail`)data={id:businessId,name:'Lá Êm Spa'};
  else if(p.startsWith('/reviews/service/')){
   expect(req.headers()['authorization']).toBeUndefined();expect(req.headers()['cookie']).toBeUndefined();
   const i=rows.findIndex(row=>p.endsWith(row.id));
   if(i===2&&fail){code=503;data={message:'Unavailable'};}
   else data={items:i===1?[]:[{customerName:'Minh Anh',itemRatings:[{rating:5,comment:'Nhân viên tận tâm, dịch vụ rất dễ chịu.'}]}],metrics:{reviewCount:i===1?0:12,ratedUnitCount:i===1?0:14,unitRatingAverage:i===1?null:4.8}};
  }
  await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.goto('http://127.0.0.1:5197/explore');const cards=page.locator('.bb-service-discovery-card');await expect(cards).toHaveCount(3);await cards.first().scrollIntoViewIfNeeded();
 await expect(cards.first().getByRole('link',{name:/4,8/})).toHaveAttribute('href',`/explore/services/${rows[0].id}#detail-section-6`);
 await expect(cards.first()).toContainText('12 lượt đánh giá');await expect(cards.first()).toContainText('Minh Anh');await expect(cards.first()).toContainText('Nhân viên tận tâm');
 await expect(cards.nth(1)).toContainText('Chưa có đánh giá dịch vụ');await cards.nth(2).scrollIntoViewIfNeeded();await expect(cards.nth(2).getByRole('button',{name:'Tải lại đánh giá'})).toBeVisible();fail=false;await cards.nth(2).getByRole('button',{name:'Tải lại đánh giá'}).click();await expect(cards.nth(2)).toContainText('12 lượt đánh giá');
 const dir=path.resolve('.local/service-discovery-cards');fs.mkdirSync(dir,{recursive:true});
 for(const viewport of [{width:1440,height:1000},{width:820,height:900},{width:390,height:844},{width:320,height:700}]){await page.setViewportSize(viewport);await cards.first().scrollIntoViewIfNeeded();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await cards.evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1))).toBe(true);await page.screenshot({path:path.join(dir,'cards-'+viewport.width+'.png')});}
 await expect(cards.first().getByRole('link',{name:'Đặt dịch vụ'})).toHaveAttribute('href',`/customer/book?serviceId=${rows[0].id}`);await cards.first().getByRole('button',{name:'Lưu dịch vụ',exact:true}).click();await expect(page).toHaveURL(/\/login\?from=/);
 expect(writes).toEqual([]);expect(errors).toEqual([]);console.log(JSON.stringify({status:'PASS',checks:['real review metrics and customer comment','unrated service and retry after read error','anonymous review requests without credentials','save/detail/book destinations retained','1440/820/390/320px without overflow'],screenshots:dir}));
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
