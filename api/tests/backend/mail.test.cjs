const {test}=require('node:test'),assert=require('node:assert/strict'),net=require('node:net');
test('configured recovery mail traverses a real local SMTP protocol without external delivery',async()=>{
 process.env.NODE_ENV='test';
 const {MailService}=await import('../../dist/auth/mail.service.js');let message='';
 const server=net.createServer(socket=>{
  socket.write('220 local.test SMTP fixture\r\n');let buffer='',inData=false;
  socket.on('data',chunk=>{buffer+=chunk.toString();let end;while((end=buffer.indexOf('\r\n'))!==-1){const line=buffer.slice(0,end);buffer=buffer.slice(end+2);
   if(inData){if(line==='.') {inData=false;socket.write('250 accepted\r\n');}else message+=line+'\n';continue;}
   if(/^EHLO|^HELO/.test(line))socket.write('250-local.test\r\n250 8BITMIME\r\n');
   else if(/^MAIL FROM|^RCPT TO|^RSET/.test(line))socket.write('250 ok\r\n');
   else if(line==='DATA'){inData=true;socket.write('354 send data\r\n');}
   else if(line==='QUIT'){socket.end('221 bye\r\n');}
   else socket.write('502 unsupported\r\n');
  }});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  process.env.SMTP_HOST='127.0.0.1';process.env.SMTP_PORT=String(server.address().port);process.env.SMTP_FROM='test-only@example.invalid';process.env.PASSWORD_RESET_URL='https://test-only.invalid/reset';
  await new MailService().sendPasswordReset('synthetic-recipient@example.invalid','TEST_ONLY_RESET_TOKEN');
  assert.match(message,/TEST_ONLY_RESET_TOKEN/);assert.match(message,/synthetic-recipient@example.invalid/);
  delete process.env.SMTP_HOST;await assert.rejects(()=>new MailService().sendPasswordReset('x@example.invalid','secret'),/not configured/);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
