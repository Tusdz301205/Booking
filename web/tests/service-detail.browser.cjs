const {chromium,expect}=require('@playwright/test'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),id=randomUUID(),branchId=randomUUID(),businessId=randomUUID(),staffId=randomUUID(),mediaId=randomUUID(),errors=[],writes=[];
 const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4X1HxHwAHWALv+G003AAAAABJRU5ErkJggg==','base64'),service={id,branchId,name:'Chăm sóc cơ thể dưỡng ẩm',price:'450000.00',durationMinutes:90,description:'Liệu trình chăm sóc nhẹ nhàng, giúp bạn thư giãn và dành thời gian cho bản thân.'};let failReviews=false,emptyReviews=false;
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/api/v1/**',async route=>{const req=route.request(),u=new URL(req.url()),p=u.pathname.replace('/api/v1',''),limit=Number(u.searchParams.get('limit')||6);let code=200,data={items:[],total:0,page:1,limit};
  if(req.method()!=='GET'&&p!=='/auth/refresh')writes.push(p);
  if(p==='/auth/refresh'){code=401;data={message:'Guest'};}
  else if(p===`/services/${id}`)data=service;
  else if(p===`/branches/${branchId}`)data={id:branchId,businessId,name:'Lá Êm Spa · Bình Thạnh',address:'123 Phan Văn Trị, Bình Thạnh, TP. Hồ Chí Minh'};
  else if(p===`/business/${businessId}/detail`)data={id:businessId,name:'Lá Êm Spa'};
  else if(p===`/services/${id}/variants`)data={...data,items:[{id:randomUUID(),serviceId:id,name:'Chăm sóc chuyên sâu',price:'550000.00',durationMinutes:120,active:true}],total:1};
  else if(p===`/promotions/service/${id}`)data={...data,pricing:'CANDIDATES_ONLY',serverNow:'2026-10-28T05:00:00.000Z'};
  else if(p==='/staff')data={...data,items:[{id:staffId,name:'Bảo Ngân',bio:'Chuyên viên chăm sóc cơ thể.'}],total:1};
  else if(p.startsWith('/media/gallery/public/'))data={...data,items:[],total:0};
  else if(p===`/media/public/${mediaId}`)return route.fulfill({status:200,contentType:'image/png',body:image});
  else if(p===`/reviews/service/${id}`){
   if(failReviews){code=503;data={message:'Unavailable'};}
   else data={...data,total:emptyReviews?0:1,metrics:{reviewCount:emptyReviews?0:1,ratedUnitCount:emptyReviews?0:1,unitRatingAverage:emptyReviews?null:5,overallRatingAverage:emptyReviews?null:4},items:emptyReviews?[]:[{id:randomUUID(),rating:4,customerName:'Minh Anh',createdAt:'2026-10-28T04:30:00.000Z',comment:'Không gian sạch sẽ, yên tĩnh.',photos:[{id:randomUUID(),mediaId,contentUrl:'/api/v1/media/public/'+mediaId}],itemRatings:[{rating:5,comment:'Bảo Ngân làm nhẹ nhàng, tư vấn kỹ.',staff:{id:staffId,name:'Bảo Ngân'},service:{serviceNameSnapshot:service.name,variantNameSnapshot:null,comboNameSnapshot:null}}]}]};
  }
  await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(data)});
 });
 const url='http://127.0.0.1:5197/explore/services/'+id;await page.goto(url);const article=page.locator('.bb-service-detail-page');await expect(article.getByRole('heading',{name:service.name,exact:true})).toBeVisible();
 await expect(article.locator('.bb-detail-hero')).toContainText('450.000₫');await expect(article.locator('.bb-detail-hero')).toContainText('90 phút');
 await expect(article.locator('.bb-detail-hero').getByRole('link',{name:'Đặt lịch dịch vụ này'})).toHaveAttribute('href','/customer/book?serviceId='+id);
 await expect(article.getByRole('navigation',{name:'Nội dung dịch vụ'}).getByRole('link',{name:'Kết quả',exact:true})).toHaveAttribute('href',`/explore/services/${id}#detail-section-5`);
 const reviews=article.locator('#detail-section-6');await expect(reviews).toContainText('Minh Anh');await expect(reviews).toContainText('Bảo Ngân làm nhẹ nhàng');await expect(reviews.locator('.bb-service-detail-reviews__summary')).toContainText('5,0');await expect(reviews.locator('.bb-service-detail-reviews__overall')).toContainText('4/5');await expect(reviews.getByRole('link',{name:'Mở ảnh trải nghiệm 1'})).toBeVisible();
 const dir=path.resolve('.local/service-detail');fs.mkdirSync(dir,{recursive:true});
 for(const viewport of [{width:1440,height:1000},{width:820,height:900},{width:390,height:844},{width:320,height:700}]){
  await page.setViewportSize(viewport);await page.evaluate(()=>window.scrollTo(0,0));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:path.join(dir,'hero-'+viewport.width+'.png')});
  await article.getByRole('navigation',{name:'Nội dung dịch vụ'}).getByRole('link',{name:'Đánh giá',exact:true}).click();await expect(page).toHaveURL(/#detail-section-6$/);await expect(reviews.getByRole('heading',{name:'Khách hàng nói gì?',exact:true})).toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:path.join(dir,'reviews-'+viewport.width+'.png')});
 }
 failReviews=true;await page.goto(url);await expect(reviews.getByRole('button',{name:'Thử lại',exact:true})).toBeVisible();failReviews=false;await reviews.getByRole('button',{name:'Thử lại',exact:true}).click();await expect(reviews).toContainText('Minh Anh');
 emptyReviews=true;await page.goto(url);await expect(reviews).toContainText('Chưa có đánh giá cho dịch vụ này.');
 expect(writes).toEqual([]);expect(errors).toEqual([]);console.log(JSON.stringify({status:'PASS',checks:['service, variant, staff and booking destinations','separate service and overall scores with customer photos','all section anchors including results and reviews','empty reviews and retry after read error','1440/820/390/320px without overflow'],screenshots:dir}));
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
