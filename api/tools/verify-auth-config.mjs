import nodemailer from 'nodemailer';

const clientId=process.env.GOOGLE_CLIENT_ID?.trim();
console.log('Google OAuth:',clientId&&/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)?'configured':'missing GOOGLE_CLIENT_ID');
const {SMTP_HOST:host,SMTP_USER:user,SMTP_PASSWORD:pass,SMTP_FROM:from}=process.env;
if(!host||!user||!pass||!from||/REPLACE_WITH/.test(host+user+from)) {
  console.error('SMTP: fill SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM in .env.');
  process.exitCode=1;
} else {
  const port=Number(process.env.SMTP_PORT??465);
  const transport=nodemailer.createTransport({host,port,secure:port===465,requireTLS:port!==465,auth:{user,pass},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,logger:false,debug:false});
  try {
    await transport.verify();
    console.log('SMTP: connection and authentication verified.');
    if(process.argv.includes('--send-test')) {
      const result=await transport.sendMail({from,to:user,subject:'Hẹn Xinh — Kiểm tra cấu hình email',text:'Đây là email kiểm tra chức năng gửi thư của Hẹn Xinh.\n\nKết nối Gmail SMTP đã được xác thực thành công. Email này không phải yêu cầu đặt lại mật khẩu và không thay đổi tài khoản nào.\n\nBạn có thể quay lại website và dùng chức năng Quên mật khẩu để nhận mã xác nhận thật.'});
      if(!result.accepted.length||result.rejected?.length)throw new Error('Test email not accepted');
      console.log('SMTP: Gmail accepted the test email sent to the configured SMTP_USER. Check Inbox or Spam.');
    } else console.log('No email was sent.');
  }
  catch {console.error('SMTP verification failed. Check network, Gmail 2-Step Verification and App Password.');process.exitCode=1;}
  finally{transport.close();}
}
