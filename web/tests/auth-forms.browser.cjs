const {chromium,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext(),page=await context.newPage(),errors=[],writes=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/api/v1/**',async route=>{const p=new URL(route.request().url()).pathname;if(p.endsWith('/auth/google/config'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({enabled:false})});if(route.request().method()!=='GET'&&!p.endsWith('/auth/refresh'))writes.push(p);await route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({message:'Unauthenticated fixture'})});});
  const dir=path.resolve('.local/auth-forms');fs.mkdirSync(dir,{recursive:true});
  for(const [name,url] of [['login','/login'],['business-login','/login?from=%2Fsalon'],['customer-register','/register/customer'],['business-register','/register/business']]){
   await page.goto('http://127.0.0.1:5197'+url);await expect(page.locator('.bb-auth-shell--renewed')).toBeVisible();
   for(const viewport of [{width:1440,height:900},{width:820,height:900},{width:390,height:844},{width:320,height:700}]){
    await page.setViewportSize(viewport);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const fields=await page.locator('.bb-auth-field').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,width:r.width};}));
    expect(fields.every(r=>Math.abs(r.width-fields[0].width)<2&&Math.abs(r.x-fields[0].x)<2)).toBe(true);
    await page.screenshot({path:path.join(dir,name+'-'+viewport.width+'.png'),fullPage:true});
   }
   const password=page.locator('input[autocomplete="'+(name.includes('register')?'new-password':'current-password')+'"]').first();
   await page.getByRole('button',{name:'Hiện mật khẩu',exact:true}).click();await expect(password).toHaveAttribute('type','text');await page.getByRole('button',{name:'Ẩn mật khẩu',exact:true}).click();await expect(password).toHaveAttribute('type','password');
   await page.locator('button[type="submit"]').click();await expect(page.locator('.bb-auth-field.has-error').first()).toBeVisible();
   if(name.includes('register')){await page.locator('#register-password').fill('ExamplePassword123');await expect(page.locator('.bb-auth-strength')).toHaveAttribute('data-score','4');await page.locator('label[for="register-terms"]').click();await expect(page.locator('#register-terms')).toBeChecked();}
  }
  expect(errors).toEqual([]);expect(writes).toEqual([]);console.log(JSON.stringify({status:'PASS',checks:['four customer/business account forms','aligned controls at 1440/820/390/320px','password visibility, validation, strength and terms','no account created or real API writes'],screenshots:dir}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
