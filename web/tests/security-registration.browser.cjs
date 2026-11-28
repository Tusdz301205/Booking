const {chromium,expect}=require('@playwright/test'),{randomUUID}=require('node:crypto');
(async()=>{
 const {preview}=await import('vite'),server=await preview({preview:{host:'127.0.0.1',port:0,strictPort:false,open:false}});let browser;
 try{
  const origin='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({channel:'chrome',headless:true});
  for(const audience of ['customer','business']){
   const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),requestId=randomUUID(),calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));let attempts=0;
   await context.route('**/api/v1/**',async route=>{const request=route.request(),p=new URL(request.url()).pathname;let status=200,body={};
    if(p.endsWith('/auth/refresh')){status=401;body={message:'Synthetic guest'};}
    else if(p.endsWith('/auth/google/config'))body={enabled:false};
    else if(p.endsWith('/auth/register')){calls.push(p);status=202;body={accepted:true,requestId,expiresIn:600,resendAfter:60};}
    else if(p.endsWith('/auth/register/verify')){calls.push(p);expect(request.postDataJSON()).toEqual({requestId,code:attempts===0?'000000':'123456'});if(attempts++===0){status=400;body={message:'Invalid code'};}else body={success:true};}
    else throw Error('Unexpected request '+p);
    return route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
   });
   await page.goto(origin+'/register/'+audience);await page.locator('#register-fullName').fill('Synthetic Registration');await page.locator('#register-email').fill('synthetic@example.invalid');await page.locator('#register-password').fill('Synthetic Password 2026!');await page.locator('#register-confirmPassword').fill('Synthetic Password 2026!');await page.locator('label[for="register-terms"]').click();await page.getByRole('button',{name:'Tạo tài khoản',exact:true}).click();
   await expect(page.getByRole('heading',{name:'Xác minh email',exact:true})).toBeVisible();expect(calls).toHaveLength(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.getByLabel('Mã xác minh').fill('000000');await page.getByRole('button',{name:'Xác minh email',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Mã không đúng');expect(page.url()).toContain('/register/');
   await page.getByLabel('Mã xác minh').fill('123456');await page.getByRole('button',{name:'Xác minh email',exact:true}).click();await expect(page).toHaveURL(/\/login(?:\?|$)/);expect(calls).toHaveLength(3);expect(errors).toEqual([]);await context.close();
  }
  console.log('PASS: customer + business email verification, wrong-code correction, no auto-login, 390px.');
 }finally{await browser?.close();await new Promise(resolve=>server.httpServer.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
