const net=require('node:net');
exports.smtpFixture=async()=>{
 const messages=[];const server=net.createServer(socket=>{
  socket.write('220 fixture.test SMTP\r\n');let buffer='',data=false,message='';
  socket.on('data',chunk=>{buffer+=chunk.toString();let at;while((at=buffer.indexOf('\r\n'))!==-1){const line=buffer.slice(0,at);buffer=buffer.slice(at+2);
   if(data){if(line==='.'){data=false;messages.push(message);message='';socket.write('250 accepted\r\n');}else message+=line+'\n';continue;}
   if(/^EHLO|^HELO/.test(line))socket.write('250-fixture.test\r\n250 8BITMIME\r\n');
   else if(/^MAIL FROM|^RCPT TO|^RSET/.test(line))socket.write('250 ok\r\n');
   else if(line==='DATA'){data=true;socket.write('354 message\r\n');}
   else if(line==='QUIT')socket.end('221 bye\r\n');else socket.write('502 unsupported\r\n');
  }});
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return {port:server.address().port,messages,close:()=>new Promise(r=>server.close(r)),async nextToken(index=0){
  const until=Date.now()+6000;while(!messages[index]&&Date.now()<until)await new Promise(r=>setTimeout(r,10));
  const text=(messages[index]??'').replace(/=\n/g,'').replace(/=3D/g,'=');const token=text.match(/token=([a-f0-9]{64})/);if(!token)throw Error('No real SMTP reset token received');return token[1];
 }};
};
