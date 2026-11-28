const path=require('node:path');
module.exports=async({p,fixture,base,expect,out,results,visit,login})=>{
 await login(p,'owner');await expect(p.getByRole('heading',{name:'Hồ sơ cá nhân',exact:true})).toBeVisible();
 await visit(p,'/salon/profile?businessId='+fixture.secondBusinessId);await expect(p.getByRole('heading',{name:'TEST ONLY Web second business',exact:true})).toBeVisible();
 await p.getByRole('button',{name:'Ẩn doanh nghiệp',exact:true}).click();const dialog=p.getByRole('dialog');await expect(dialog).toContainText('phiên hiện tại sẽ kết thúc');
 await p.screenshot({path:path.join(out,'owner-business-removal-confirmation.png'),fullPage:true});
 const removed=p.waitForResponse(r=>r.url().endsWith('/business/'+fixture.secondBusinessId)&&r.request().method()==='DELETE'),loggedOut=p.waitForResponse(r=>r.url().endsWith('/auth/logout'));
 await dialog.getByRole('button',{name:'Xác nhận ẩn doanh nghiệp',exact:true}).click();expect((await removed).status()).toBe(200);expect((await loggedOut).status()).toBe(200);await expect(p).toHaveURL(/\/login$/);
 await login(p,'owner');await expect(p.getByRole('heading',{name:'Hồ sơ cá nhân',exact:true})).toBeVisible();expect(new URL(p.url()).searchParams.get('businessId')).toBe(fixture.businessId);
 await visit(p,'/salon/profile?businessId='+fixture.secondBusinessId);await expect(p.getByRole('heading',{name:'Doanh nghiệp trên đường dẫn không hợp lệ',exact:true})).toBeVisible();expect(await p.getByRole('heading',{name:'TEST ONLY Web second business',exact:true}).count()).toBe(0);
 await p.getByRole('button',{name:'Đăng xuất',exact:true}).click();await expect(p).toHaveURL(/\/login$/);results.push({scenario:'Owner confirmed Business soft removal ends bound session; next login exposes only remaining own Business and blocks removed URL',status:'PASS'});
};
