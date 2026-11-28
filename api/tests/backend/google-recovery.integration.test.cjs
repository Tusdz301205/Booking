const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const net=require('node:net');

async function smtpFixture(){
 const messages=[],sockets=new Set();
 const server=net.createServer(socket=>{
  sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.write('220 local.test ESMTP\r\n');
  let buffer='',data=false,message='';
  socket.on('data',chunk=>{buffer+=chunk;let end;while((end=buffer.indexOf('\r\n'))>=0){const line=buffer.slice(0,end);buffer=buffer.slice(end+2);
   if(data){if(line==='.') {data=false;messages.push(message);message='';socket.write('250 accepted\r\n');}else message+=line+'\n';continue;}
   if(/^EHLO|^HELO/.test(line))socket.write('250-local.test\r\n250 8BITMIME\r\n');
   else if(/^MAIL FROM|^RCPT TO|^RSET/.test(line))socket.write('250 ok\r\n');
   else if(line==='DATA'){data=true;socket.write('354 send data\r\n');}
   else if(line==='QUIT')socket.end('221 bye\r\n');
   else socket.write('502 unsupported\r\n');
  }});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {messages,port:server.address().port,async code(index){for(let i=0;i<150;i++){const match=messages[index]?.match(/\b(\d{6})\b/);if(match)return match[1];await new Promise(resolve=>setTimeout(resolve,20));}throw new Error('No recovery message delivered to local SMTP fixture');},async close(){for(const socket of sockets)socket.destroy();await new Promise(resolve=>server.close(resolve));}};
}

test('Google identity and email-code recovery use real HTTP, PostgreSQL and local SMTP', {skip:!process.env.DATABASE_URL,timeout:60000},async()=>{
 const smtp=await smtpFixture(),suffix=randomUUID(),email=`auth-test-${suffix}@example.invalid`,googleEmail=`auth-test-${suffix}@gmail.com`,ownerEmail=`auth-owner-${suffix}@gmail.com`,unknown=`auth-unknown-${suffix}@example.invalid`,challengeIds=[];
 Object.assign(process.env,{NODE_ENV:'test',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.port),SMTP_FROM:'test-only@example.invalid',SMTP_USER:'',SMTP_PASSWORD:'',GOOGLE_CLIENT_ID:'test-client.apps.googleusercontent.com',JWT_ACCESS_SECRET:randomBytes(48).toString('hex'),JWT_REFRESH_SECRET:randomBytes(48).toString('hex')});
 const {createApp}=await import('../../dist/main.js'),{PrismaService}=await import('../../dist/prisma/prisma.service.js'),{GoogleService}=await import('../../dist/auth/google.service.js');
 const app=await createApp();app.useLogger(false);const db=app.get(PrismaService).client;
 try{
  await app.listen(0,'127.0.0.1');const base=(await app.getUrl())+'/api/v1/auth';
  const post=(route,body,cookie)=>fetch(base+route,{method:'POST',headers:{'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
  assert.equal((await post('/register',{email,password:'Original test password 123!',fullName:'Auth test only'})).status,201);
  const login=await post('/login',{email,password:'Original test password 123!'});assert.equal(login.status,200);const oldSession=await login.json();
  const knownResponse=await post('/forgot-password/code',{email}),unknownResponse=await post('/forgot-password/code',{email:unknown});
  assert.equal(knownResponse.status,202);assert.equal(unknownResponse.status,202);
  const known=await knownResponse.json(),unknownResult=await unknownResponse.json();
  challengeIds.push(known.requestId,unknownResult.requestId);
  assert.deepEqual(Object.keys(known).sort(),Object.keys(unknownResult).sort());assert.equal(known.accepted,true);assert.equal(unknownResult.accepted,true);
  const code=await smtp.code(0);assert.equal(smtp.messages.length,1);
  const stored=await db.passwordResetCode.findUniqueOrThrow({where:{id:known.requestId}});assert.notEqual(stored.codeHash,code);assert.equal(stored.attempts,0);
  const duplicate=await post('/forgot-password/code',{email});assert.equal((await duplicate.json()).requestId,known.requestId);
  const wrong=code==='000000'?'111111':'000000';
  assert.equal((await post('/reset-password/code',{requestId:known.requestId,code:wrong,newPassword:'New test password 456!'})).status,400);
  assert.equal((await db.passwordResetCode.findUniqueOrThrow({where:{id:known.requestId}})).attempts,1);
  const race=await Promise.all([post('/reset-password/code',{requestId:known.requestId,code,newPassword:'New test password 456!'}),post('/reset-password/code',{requestId:known.requestId,code,newPassword:'New test password 456!'})]);assert.deepEqual(race.map(response=>response.status).sort(),[200,400]);
  assert.ok((await db.userSession.findUniqueOrThrow({where:{id:oldSession.sessionId}})).revokedAt);
  assert.equal((await post('/login',{email,password:'Original test password 123!'})).status,401);
  assert.equal((await post('/login',{email,password:'New test password 456!'})).status,200);
  await db.passwordResetCode.update({where:{id:known.requestId},data:{createdAt:new Date(Date.now()-61000)}});
  const expired=await (await post('/forgot-password/code',{email})).json(),expiredCode=await smtp.code(1);
  challengeIds.push(expired.requestId);
  await db.passwordResetCode.update({where:{id:expired.requestId},data:{expiresAt:new Date(Date.now()-1000),createdAt:new Date(Date.now()-61000)}});
  assert.equal((await post('/reset-password/code',{requestId:expired.requestId,code:expiredCode,newPassword:'Never used test password!'})).status,400);
  const limited=await (await post('/forgot-password/code',{email})).json(),limitedCode=await smtp.code(2),bad=limitedCode==='000000'?'111111':'000000';
  challengeIds.push(limited.requestId);
  for(let i=0;i<5;i++)assert.equal((await post('/reset-password/code',{requestId:limited.requestId,code:bad,newPassword:'Never used test password!'})).status,400);
  assert.equal((await db.passwordResetCode.findUniqueOrThrow({where:{id:limited.requestId}})).attempts,5);
  assert.equal((await post('/reset-password/code',{requestId:limited.requestId,code:limitedCode,newPassword:'Never used test password!'})).status,400);

  // The Google verifier is substituted; no test logs in to an external account.
  const configResponse=await fetch(base+'/google/config'),config=await configResponse.json(),cookie=configResponse.headers.get('set-cookie').split(';')[0];
  let nonce='wrong',identity={sub:'test-'+suffix,email:googleEmail,email_verified:true,name:'Google test only'};const credential='test-credential-'.repeat(10),google=app.get(GoogleService);
  google.client.verifyIdToken=async options=>{assert.equal(options.audience,process.env.GOOGLE_CLIENT_ID);assert.equal(options.idToken,credential);return {getPayload:()=>({...identity,nonce})};};
  assert.equal((await post('/google',{credential},cookie)).status,401);
  nonce=config.nonce;
  const signed=await post('/google',{credential,accountType:'CUSTOMER'},cookie);assert.equal(signed.status,200);const session=await signed.json();assert.equal(session.workspace,'CUSTOMER');assert.equal(session.refreshToken,undefined);
  const second=await post('/google',{credential,accountType:'BUSINESS_OWNER'},cookie);assert.equal(second.status,200);assert.equal((await second.json()).user.id,session.user.id);
  assert.equal(await db.user.count({where:{email:googleEmail}}),1);assert.equal(await db.businessOwnerProfile.count({where:{userId:session.user.id}}),0);
  identity={...identity,sub:'owner-'+suffix,email:ownerEmail};const ownerResponse=await post('/google',{credential,accountType:'BUSINESS_OWNER'},cookie);assert.equal(ownerResponse.status,200);const owner=await ownerResponse.json();assert.equal(owner.workspace,'SALON');assert.equal(owner.onboardingRequired,true);assert.equal(await db.businessOwnerProfile.count({where:{userId:owner.user.id}}),1);
  identity={...identity,sub:'outside-'+suffix,email};assert.equal((await post('/google',{credential},cookie)).status,409);
  identity={...identity,email_verified:false};assert.equal((await post('/google',{credential},cookie)).status,401);
 }finally{
  await app.get((await import('../../dist/auth/recovery.service.js')).RecoveryService).onModuleDestroy();
  const users=await db.user.findMany({where:{email:{in:[email,googleEmail,ownerEmail]}},select:{id:true}}),ids=users.map(user=>user.id);
  // Audit history is append-only. Retire only this run's test identities.
  try {
   const now=new Date();
   await db.user.updateMany({where:{id:{in:ids}},data:{isActive:false,deletedAt:now}});
   await db.userSession.updateMany({where:{userId:{in:ids},revokedAt:null},data:{revokedAt:now}});
   await db.passwordResetCode.updateMany({where:{OR:[{userId:{in:ids}},{id:{in:challengeIds}}]},data:{consumedAt:now}});
   await db.accountToken.updateMany({where:{userId:{in:ids}},data:{consumedAt:now}});
  }finally{await app.close();await smtp.close();}
 }
});
