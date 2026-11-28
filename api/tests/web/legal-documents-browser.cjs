const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
// Live forms, real private files and actual server transitions. Admin review is
// a test prerequisite through its real API; Admin UI acceptance belongs T015.
module.exports=async({p,fixture,base,expect,out,results,visit})=>{
 const pdf=Buffer.from('%PDF-1.7\nTEST ONLY legal browser evidence\n%%EOF\n');
 const panel=()=>p.locator('.bb-card').filter({has:p.getByRole('heading',{name:'Hồ sơ pháp lý',exact:true})});
 const upload=async(kind,id,replace=false,bytes=pdf)=>{
  const target=panel();await expect(target.locator('input[type=file]')).toBeEnabled();
  const saved=p.waitForResponse(r=>r.url().includes(`/api/v1/${kind}/${id}/documents`)&&r.request().method()===(replace?'PATCH':'POST'));
  await target.locator('input[type=file]').setInputFiles({name:'TEST ONLY legal.pdf',mimeType:'application/pdf',buffer:bytes});
  const response=await saved;expect(response.status()).toBe(replace?200:201);const document=await response.json();
  await expect(target.getByRole('button',{name:'Tải PDF',exact:true})).toHaveCount(1);return document;
 };
 await visit(p,'/salon/onboarding?businessId='+fixture.secondBusinessId);
 await expect(p.getByLabel('Tên thương hiệu')).toHaveValue('TEST ONLY Web second business');
 let document=await upload('business',fixture.secondBusinessId);
 expect(document.status).toBe('SUBMITTED');expect(document.contentUrl).toContain('/content');
 const downloaded=p.waitForEvent('download');await panel().getByRole('button',{name:'Tải PDF',exact:true}).click();const file=await downloaded;expect(fs.readFileSync(await file.path()).equals(pdf)).toBe(true);expect(file.suggestedFilename()).toBe('BUSINESS_LICENSE.pdf');
 await panel().getByRole('button',{name:'Thay tệp',exact:true}).click();const second=Buffer.from('%PDF-1.7\nTEST ONLY replacement browser evidence\n%%EOF\n');const originalId=document.id,originalMedia=document.mediaId;
 document=await upload('business',fixture.secondBusinessId,true,second);expect(document.id).toBe(originalId);expect(document.mediaId).not.toBe(originalMedia);
 const submitting=p.waitForResponse(r=>r.url().endsWith('/business/'+fixture.secondBusinessId+'/submit'));
 await panel().getByRole('button',{name:'Gửi duyệt hồ sơ',exact:true}).click();const pending=await(await submitting).json();expect(pending.status).toBe('PENDING');
 await expect(panel().locator('input[type=file]')).toHaveCount(0);await expect(panel().getByRole('button',{name:'Gửi duyệt hồ sơ',exact:true})).toHaveCount(0);
 await p.screenshot({path:path.join(out,'owner-business-private-pending.png'),fullPage:true});
 await visit(p,'/salon/profile?businessId='+fixture.secondBusinessId);await expect(p.getByRole('heading',{name:'Hồ sơ cơ sở',exact:true})).toBeVisible();
 await p.getByRole('button',{name:'Thêm chi nhánh',exact:true}).click();const name='TEST ONLY legal branch '+randomUUID().slice(0,8);
 await p.getByLabel('Tên chi nhánh').fill(name);await p.getByLabel('Địa chỉ',{exact:false}).fill('TEST ONLY legal synthetic address');
 await p.getByLabel('Quận/huyện hoặc khu vực').fill('TEST ONLY Web district');
 const creating=p.waitForResponse(r=>r.url().includes('/branches/business/')&&r.request().method()==='POST');await p.getByRole('button',{name:'Lưu chi nhánh',exact:true}).click();const branch=await(await creating).json();expect(branch.status).toBe('DRAFT');
 await upload('branches',branch.id);const conflict=p.waitForResponse(r=>r.url().endsWith('/branches/'+branch.id+'/submit'));
 await panel().getByRole('button',{name:'Gửi duyệt hồ sơ',exact:true}).click();expect((await conflict).status()).toBe(409);await expect(panel().getByRole('alert')).toBeVisible();
 const adminContext=await p.context().browser().newContext();try{
  const logged=await adminContext.request.post(base+'/api/v1/auth/login',{data:{email:fixture.admin.email,password:fixture.password}});expect(logged.status()).toBe(200);const tokens=await logged.json();
  const approved=await adminContext.request.post(base+'/api/v1/admin/approvals/businesses/'+fixture.secondBusinessId+'/review',{headers:{authorization:'Bearer '+tokens.accessToken},data:{decision:'APPROVE',expectedUpdatedAt:pending.updatedAt}});expect(approved.status()).toBe(200);expect((await approved.json()).status).toBe('APPROVED');
 }finally{await adminContext.close();}
 await panel().getByRole('button',{name:'Tải lại hồ sơ',exact:true}).last().click();await expect(panel().getByRole('button',{name:'Gửi duyệt hồ sơ',exact:true})).toBeEnabled();
 const branchSubmitting=p.waitForResponse(r=>r.url().endsWith('/branches/'+branch.id+'/submit'));await panel().getByRole('button',{name:'Gửi duyệt hồ sơ',exact:true}).click();expect((await(await branchSubmitting).json()).status).toBe('PENDING');
 await expect(panel().locator('input[type=file]')).toHaveCount(0);await expect(panel().getByRole('button',{name:'Gửi duyệt hồ sơ',exact:true})).toHaveCount(0);await p.screenshot({path:path.join(out,'owner-branch-private-pending.png'),fullPage:true});
 results.push({scenario:'Owner live private PDF upload/link/download/optimistic replacement/Business submit/PENDING lock; Branch prerequisite409 then actual Admin API approval and Branch submit',status:'PASS'});
 await visit(p,'/salon/account?businessId='+fixture.businessId);await expect(p.getByRole('heading',{name:'Hồ sơ cá nhân',exact:true})).toBeVisible();
};
