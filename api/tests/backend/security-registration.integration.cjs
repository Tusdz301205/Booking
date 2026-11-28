// Run only through security-private-postgres.cjs: never accepts DATABASE_URL.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url'),{randomBytes,randomUUID}=require('node:crypto');
const url=process.env.GLOWME_SECURITY_TEST_DB_URL;
assert.ok(url,'Private test database required');
const target=new URL(url);
assert.equal(target.hostname,'127.0.0.1');assert.equal(target.username,'glowme_security_test');assert.equal(target.port,'55471');assert.equal(target.pathname,'/postgres');
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:url,JWT_ACCESS_SECRET:randomBytes(40).toString('hex'),JWT_REFRESH_SECRET:randomBytes(40).toString('hex'),SEPAY_WALLET_ENABLED:'true',SEPAY_WALLET_WEBHOOK_SECRET:randomBytes(40).toString('hex'),SEPAY_WALLET_BANK_CODE:'MBbank',SEPAY_WALLET_ACCOUNT_NUMBER:'0000000000',SEPAY_WALLET_ACCOUNT_NAME:'SYNTHETIC TEST ONLY'});
Object.assign(process.env,{R2_ACCOUNT_ID:'0'.repeat(32),R2_ACCESS_KEY_ID:'SYNTHETIC-ONLY',R2_SECRET_ACCESS_KEY:'SYNTHETIC-ONLY',R2_BUCKET_NAME:'synthetic-test',R2_ENDPOINT:'https://'+'0'.repeat(32)+'.r2.cloudflarestorage.com'});
require('@aws-sdk/client-s3').S3Client.prototype.send=async()=>{throw Error('External storage calls are forbidden in this test');};
const base=path.resolve(process.env.GLOWME_SECURITY_BUILD_DIR||'.local/security-fixes-20261112/dist');
const compiled=file=>import(pathToFileURL(path.join(base,file)).href);
const status=n=>error=>error?.getStatus?.()===n;
test('security migration, email registration and shared budgets on an isolated PostgreSQL cluster',async t=>{
 require('reflect-metadata');require('@nestjs/common').Logger.overrideLogger(['error','warn']);
 const {MailService}=await compiled('auth/mail.service.js'),{PrismaService}=await compiled('prisma/prisma.service.js'),{RegistrationService}=await compiled('auth/registration.service.js'),{AuthService,hashPassword}=await compiled('auth/auth.service.js'),{RecoveryService}=await compiled('auth/recovery.service.js'),{TokenService}=await compiled('auth/token.service.js');
 const mails=new Map(),recoveryCodes=new Map();
 MailService.prototype.assertConfigured=()=>{};
 MailService.prototype.sendRegistrationCode=async(email,code,existing)=>{mails.set(email,{code,existing});};
 MailService.prototype.sendPasswordCode=async(email,code)=>{recoveryCodes.set(email,code);};
 const {createApp}=await compiled('main.js'),app=await createApp();
 try{
  await app.listen(0,'127.0.0.1');const origin=await app.getUrl();
  const post=(route,body)=>fetch(origin+'/api/v1/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const prisma=app.get(PrismaService),db=prisma.client,registration=app.get(RegistrationService),auth=app.get(AuthService),tokens=app.get(TokenService),password='Synthetic test password 2026!';
  let customer,customerLogin;
  await t.test('HTTP registration is generic and does not issue cookies, identity, profiles or sessions before email proof',async()=>{
   const email='customer@security.example.invalid',dto={email,fullName:'Synthetic Customer',password};
   const response=await post('auth/register',dto);assert.equal(response.status,202);assert.equal(response.headers.get('set-cookie'),null);assert.equal(response.headers.get('cache-control'),'no-store');const receipt=await response.json();assert.deepEqual(Object.keys(receipt).sort(),['accepted','expiresIn','requestId','resendAfter']);
   assert.equal(await db.user.count({where:{email}}),0);assert.equal(await db.userSession.count(),0);assert.equal(await db.customerProfile.count(),0);
   await assert.rejects(auth.login({email,password}),status(401));
   const challenge=await db.registrationChallenge.findUniqueOrThrow({where:{id:receipt.requestId}});assert.notEqual(challenge.codeHash,mails.get(email).code);assert.notEqual(challenge.passwordHash,password);
   const verified=await post('auth/register/verify',{requestId:receipt.requestId,code:mails.get(email).code});assert.equal(verified.status,200);assert.equal(verified.headers.get('set-cookie'),null);
   customer=await db.user.findUniqueOrThrow({where:{email}});assert.equal(customer.isEmailVerified,true);
   customerLogin=await auth.login({email,password});assert.equal(customerLogin.workspace,'CUSTOMER');
   const duplicate=await post('auth/register',{...dto,password:'Different attacker password!'});assert.equal(duplicate.status,202);assert.deepEqual(Object.keys(await duplicate.json()).sort(),Object.keys(receipt).sort());assert.equal(mails.get(email).existing,true);
   assert.equal(await auth.verifyPassword(password,(await db.user.findUniqueOrThrow({where:{email}})).passwordHash),true);
   await assert.rejects(registration.verify(receipt.requestId,mails.get(email).code),status(400));
  });
  await t.test('bad codes persist, are capped, expire and cannot be replayed',async()=>{
   const email='attempts@security.example.invalid',r=await registration.request({email,password,fullName:'Wrong Codes'}),right=mails.get(email).code,wrong=right==='000000'?'000001':'000000';
   for(let i=0;i<5;i++)await assert.rejects(registration.verify(r.requestId,wrong),status(400));
   const saved=await db.registrationChallenge.findUniqueOrThrow({where:{id:r.requestId}});assert.equal(saved.attempts,5);assert(saved.consumedAt);
   await assert.rejects(registration.verify(r.requestId,right),status(429));assert.equal(await db.user.count({where:{email}}),0);
   const expired=await registration.request({email:'expired@security.example.invalid',password,fullName:'Expired Code'});
   await db.registrationChallenge.update({where:{id:expired.requestId},data:{expiresAt:new Date(Date.now()-1000)}});
   await assert.rejects(registration.verify(expired.requestId,mails.get('expired@security.example.invalid').code),status(400));
  });
  await t.test('an older unverified draft cannot reserve an email or replace the password chosen by its owner',async()=>{
   const email='draft-owner@security.example.invalid',old=await registration.request({email,password:'Untrusted draft password!',fullName:'Untrusted Draft'}),oldCode=mails.get(email).code;
   const current=await registration.request({email,password,fullName:'Email Owner'});await registration.verify(current.requestId,mails.get(email).code);
   await assert.rejects(registration.verify(old.requestId,oldCode),status(400));const user=await db.user.findUniqueOrThrow({where:{email}});assert.equal(user.fullName,'Email Owner');assert.equal(await auth.verifyPassword(password,user.passwordHash),true);assert.equal(await auth.verifyPassword('Untrusted draft password!',user.passwordHash),false);
  });
  await t.test('parallel verifications create exactly one verified owner, without self-granting business/admin rights',async()=>{
   const email='owner@security.example.invalid',receipt=await registration.request({email,password,fullName:'Synthetic Owner',accountType:'BUSINESS_OWNER'}),code=mails.get(email).code;
   const results=await Promise.allSettled([registration.verify(receipt.requestId,code),registration.verify(receipt.requestId,code)]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(await db.user.count({where:{email}}),1);
   const owner=await db.user.findUniqueOrThrow({where:{email}});assert(await db.businessOwnerProfile.findUnique({where:{userId:owner.id}}));assert.equal(await db.userRole.count({where:{userId:owner.id}}),0);
   assert.equal((await auth.login({email,password,workspace:'SALON'})).onboardingRequired,true);
  });
  await t.test('unverified legacy passwords/JWT/refresh fail closed; mailbox recovery verifies and revokes old sessions',async()=>{
   const email='legacy@security.example.invalid',user=await db.user.create({data:{email,fullName:'Legacy Fixture',passwordHash:await hashPassword(password)}}),role=await db.role.findUniqueOrThrow({where:{code:'CUSTOMER'}});
   await db.customerProfile.create({data:{userId:user.id}});await db.userRole.create({data:{userId:user.id,roleId:role.id}});
   const sid=randomUUID(),refresh=tokens.newRefresh(sid,0);await db.userSession.create({data:{id:sid,userId:user.id,refreshTokenHash:refresh.hash,expiresAt:refresh.expiresAt}});
   await assert.rejects(auth.login({email,password}),status(401));await assert.rejects(auth.refresh(refresh.token),status(401));
   const before=await fetch(origin+'/api/v1/auth/context',{headers:{authorization:'Bearer '+tokens.signAccess(user.id,sid)}});assert.equal(before.status,401);
   const recovery=app.get(RecoveryService),receipt=await recovery.request(email);await recovery.reset(receipt.requestId,recoveryCodes.get(email),'Replacement verified password!');
   assert.equal((await db.user.findUniqueOrThrow({where:{id:user.id}})).isEmailVerified,true);assert((await db.userSession.findUniqueOrThrow({where:{id:sid}})).revokedAt);
   await assert.rejects(auth.login({email,password}),status(401));assert((await auth.login({email,password:'Replacement verified password!'})).accessToken);
  });
  await t.test('shared login budget is atomic across service instances and rejected attempts commit',async()=>{
   const email='shared-budget@security.example.invalid',other=new AuthService(prisma,tokens);
   for(let i=0;i<10;i++)await assert.rejects((i%2?auth:other).login({email,password:'Wrong password'}),status(401));
   await assert.rejects(auth.login({email,password}),status(429));
   const {consumeSecurityBudget,securityHash}=await compiled('auth/security-budget.js');const results=await Promise.allSettled(Array.from({length:20},()=>consumeSecurityBudget(db,'atomic-test','same-account',10,900)));
   assert.equal(results.filter(x=>x.status==='fulfilled').length,10);assert.equal(results.filter(x=>x.status==='rejected'&&status(429)(x.reason)).length,10);
   const id=securityHash('atomic-test','same-account');await db.securityBudget.update({where:{id},data:{expiresAt:new Date(Date.now()-1000)}});await consumeSecurityBudget(db,'atomic-test','same-account',10,900);assert.equal((await db.securityBudget.findUniqueOrThrow({where:{id}})).attempts,1);
  });
  await t.test('top-up quota preserves idempotency and prevents more than three pending invoices',async()=>{
   const {WalletService}=await compiled('payments/wallet.service.js'),wallet=app.get(WalletService),profile=await db.customerProfile.findUniqueOrThrow({where:{userId:customer.id}}),actor={userId:customer.id,sessionId:customerLogin.sessionId,customerId:profile.id,ownerId:null,grants:[{role:'CUSTOMER',businessId:null,branchId:null}]};
   const body={provider:'SEPAY_LIVE',amountVnd:'1000'},key='security-fixture-key-0001';const first=await wallet.topUp(actor,key,body);assert.equal((await wallet.topUp(actor,key,body)).topUp.id,first.topUp.id);
   await wallet.topUp(actor,'security-fixture-key-0002',body);await wallet.topUp(actor,'security-fixture-key-0003',body);await assert.rejects(wallet.topUp(actor,'security-fixture-key-0004',body),status(409));assert.equal(await db.walletTopUp.count(),3);
   assert.equal(await db.walletTransfer.count(),0);
   // Expired synthetic invoices still count towards the daily creation budget.
   const invoice=await db.walletTopUp.findUniqueOrThrow({where:{id:first.topUp.id}});
   for(let i=0;i<17;i++)await db.walletTopUp.create({data:{walletId:invoice.walletId,keyHash:randomBytes(32).toString('hex'),fingerprint:randomBytes(32).toString('hex'),code:'WL'+randomBytes(12).toString('hex').toUpperCase(),amountVnd:1000n,provider:'SEPAY_LIVE',expiresAt:new Date(Date.now()-1000),receiverSnapshot:invoice.receiverSnapshot}});
   // A separate wallet fixture is unnecessary: delete no data and let the
   // pending quota expire only in this synthetic cluster's fixture.
   await db.walletTopUp.updateMany({where:{walletId:invoice.walletId},data:{status:'EXPIRED'}});
   await assert.rejects(wallet.topUp(actor,'security-fixture-key-0005',body),error=>status(409)(error)&&error.message.includes('Daily'));assert.equal(await db.walletTopUp.count(),20);assert.equal(await db.walletTransfer.count(),0);
  });
  await t.test('public deep pagination fails before database query',async()=>{const response=await fetch(origin+'/api/v1/services?page=1000&limit=20');assert.equal(response.status,400);});
 }finally{await app.close();}
});
