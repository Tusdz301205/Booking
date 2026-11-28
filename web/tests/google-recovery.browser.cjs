const {chromium,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
const path=require('node:path'),fs=require('node:fs');
const base=process.env.AUTH_TEST_URL||'http://127.0.0.1:5187';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[],googleCalls=[],codeCalls=[];
  page.on('pageerror',error=>errors.push(error.message));
  const userId=randomUUID(),sessionId=randomUUID();let requestId=randomUUID(),googleConflict=true;
  await context.route('https://accounts.google.com/gsi/client',route=>route.fulfill({contentType:'application/javascript',body:`window.google={accounts:{id:{initialize(config){window.testGoogleCallback=config.callback;},renderButton(host){const button=document.createElement('button');button.textContent='Tiếp tục với Google';button.type='button';button.style='border:1px solid #ddd;padding:12px 24px;border-radius:8px';button.onclick=()=>window.testGoogleCallback({credential:'test-credential'});host.append(button);}}}};`}));
  await context.route('**/api/v1/**',async route=>{
   const url=new URL(route.request().url()),body=route.request().postDataJSON();let status=200,result={items:[],total:0,page:1,limit:10};
   if(url.pathname.endsWith('/auth/refresh')){status=401;result={message:'Authentication required'};}
   else if(url.pathname.endsWith('/auth/google/config'))result={enabled:true,clientId:'test.apps.googleusercontent.com',nonce:'a'.repeat(64)};
   else if(url.pathname.endsWith('/auth/google')){googleCalls.push(body);if(googleConflict){status=409;result={message:'Existing local account requires verification'};}else result={accessToken:'test-only',sessionId,workspace:'CUSTOMER'};}
   else if(url.pathname.endsWith('/auth/context'))result={sessionId,workspace:'CUSTOMER',user:{id:userId,email:'test@example.invalid',fullName:'Google test'},scopes:[{role:'CUSTOMER',businessId:null,branchId:null}]};
   else if(url.pathname.endsWith('/auth/forgot-password/code')){codeCalls.push(body);requestId=randomUUID();status=202;result={accepted:true,requestId,expiresIn:600,resendAfter:60};}
   else if(url.pathname.endsWith('/auth/forgot-password/code/verify')){codeCalls.push(body);if(body.requestId!==requestId||body.code!=='123456'){status=400;result={message:'Invalid request'};}else result={token:'a'.repeat(64),expiresIn:600};}
   else if(url.pathname.endsWith('/auth/reset-password')){codeCalls.push(body);if(body.token!=='a'.repeat(64)){status=400;result={message:'Invalid token'};}else result={success:true};}
   else if(url.pathname.endsWith('/notifications/unread-count'))result={unreadCount:0};
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(base+'/forgot-password');
  await page.getByLabel('Địa chỉ email',{exact:false}).fill('test@example.invalid');
  await page.getByRole('button',{name:'Gửi mã xác nhận',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Xác nhận email',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/Gửi lại sau/})).toBeDisabled();
  await page.getByLabel('Mã xác nhận',{exact:false}).fill('000000');
  await expect(page.locator('#recovery-new-password')).toHaveCount(0);
  await page.getByRole('button',{name:'Xác nhận mã',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Mã không hợp lệ');
  await expect(page.locator('#recovery-new-password')).toHaveCount(0);
  const output=path.resolve(__dirname,'../.local/auth-google-recovery');fs.mkdirSync(output,{recursive:true});
  await page.screenshot({path:path.join(output,'recovery-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:path.join(output,'recovery-mobile.png'),fullPage:true});
  await page.getByLabel('Mã xác nhận',{exact:false}).fill('123456');
  await page.getByRole('button',{name:'Xác nhận mã',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Tạo mật khẩu mới',exact:true})).toBeVisible();
  await expect(page.locator('#recovery-code')).toHaveCount(0);
  await expect(page.locator('#recovery-new-password')).toBeFocused();
  await page.getByLabel('Mật khẩu mới',{exact:false}).first().fill('New password 123!');
  await page.getByLabel('Nhập lại mật khẩu mới',{exact:false}).fill('Different password!');
  await page.getByRole('button',{name:'Lưu mật khẩu mới',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Mật khẩu nhập lại chưa khớp');expect(codeCalls).toHaveLength(3);
  await page.getByLabel('Nhập lại mật khẩu mới',{exact:false}).fill('New password 123!');
  await page.screenshot({path:path.join(output,'new-password-mobile.png'),fullPage:true});
  await page.getByRole('button',{name:'Lưu mật khẩu mới',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Mật khẩu đã được thay đổi',exact:true})).toBeVisible();
  expect(codeCalls[3]).toEqual({token:'a'.repeat(64),newPassword:'New password 123!'});
  await expect(page.locator('.bb-auth-result a')).toHaveAttribute('href','/login');
  await page.screenshot({path:path.join(output,'recovery-success-mobile.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:1000});
  await page.screenshot({path:path.join(output,'recovery-success-desktop.png'),fullPage:true});
  await page.goto(base+'/register/customer');
  await expect(page.getByRole('button',{name:'Tiếp tục với Google',exact:true})).toBeVisible();
  await page.evaluate(()=>window.testGoogleCallback({credential:'not-authorized-without-consent'}));expect(googleCalls).toHaveLength(0);
  await page.locator('label[for="register-terms"]').click();await expect(page.getByRole('checkbox')).toBeChecked();
  await page.screenshot({path:path.join(output,'google-register-mobile.png'),fullPage:true});
  await page.getByRole('button',{name:'Tiếp tục với Google',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('đăng nhập bằng mật khẩu hoặc dùng Quên mật khẩu');await expect(page).toHaveURL(/\/register\/customer/);
  googleConflict=false;await page.getByRole('button',{name:'Tiếp tục với Google',exact:true}).click();
  await expect(page).toHaveURL(/\/customer\/bookings/);expect(googleCalls).toEqual([{credential:'test-credential',accountType:'CUSTOMER'},{credential:'test-credential',accountType:'CUSTOMER'}]);
  expect(errors).toEqual([]);
  process.stdout.write(JSON.stringify({status:'PASS',checks:['Recovery request and resend cooldown','Password confirmation and wrong-code errors','Successful recovery','Mobile layouts','Google consent gate','Unverified local conflict keeps registration page and displays password/recovery guidance','Google session publication and customer navigation'],screenshots:output},null,2)+'\n');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
