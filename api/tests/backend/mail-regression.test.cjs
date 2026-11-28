const { test } = require('node:test'), assert = require('node:assert/strict'), net = require('node:net');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

async function mailService() {
  if (!process.env.STAGE2_NODEMAILER_TRIAL) return (await import('../../dist/auth/mail.service.js')).MailService;
  // Optional major-version feasibility trial only: run the unchanged service
  // source against a separate dependency, without replacing the project's mailer.
  const ts = require('typescript'), module = { exports: {} };
  const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src/auth/mail.service.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true } }).outputText;
  const localRequire = name => name === 'nodemailer' ? require(process.env.STAGE2_NODEMAILER_TRIAL) : require(name);
  vm.runInNewContext('(function(require,module,exports){' + compiled + '\n})', { process, URL })(localRequire, module, module.exports);
  return module.exports.MailService;
}
async function smtp(reject = false) {
  const messages = [], recipients = [], sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {});
    socket.write('220 local.test ESMTP\r\n'); let buffer = '', data = false, message = '';
    socket.on('data', chunk => {
      buffer += chunk; let end;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        if (data) { if (line === '.') { data = false; messages.push(message); message = ''; socket.write('250 accepted\r\n'); } else message += line + '\n'; continue; }
        if (/^EHLO|^HELO/.test(line)) socket.write('250-local.test\r\n250 8BITMIME\r\n');
        else if (/^MAIL FROM|^RSET/.test(line)) socket.write('250 ok\r\n');
        else if (/^RCPT TO/.test(line)) { recipients.push(line); socket.write(reject ? '550 PRIVATE-TEST-MARKER rejected\r\n' : '250 ok\r\n'); }
        else if (line === 'DATA') { data = true; socket.write('354 send data\r\n'); }
        else if (line === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('502 PRIVATE-TEST-MARKER unsupported\r\n');
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { messages, recipients, port: server.address().port, close: async () => { for (const s of sockets) s.destroy(); await new Promise(resolve => server.close(resolve)); } };
}

function decodeMail(raw) {
  const separator = raw.indexOf('\n\n'); assert.ok(separator >= 0, 'Missing MIME header/body separator');
  const headers = raw.slice(0, separator).replace(/\n[ \t]+/g, ' '), payload = raw.slice(separator + 2);
  const quotedPrintable = value => Buffer.from(value.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_match, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1').toString('utf8');
  const subject = headers.match(/^Subject:\s*(.*)$/mi)?.[1].replace(/\?=\s+(?==\?)/g, '?=').replace(/=\?utf-8\?([bq])\?([^?]*)\?=/gi, (_match, mode, value) => mode.toLowerCase() === 'b' ? Buffer.from(value, 'base64').toString('utf8') : quotedPrintable(value.replace(/_/g, ' ')));
  assert.match(headers, /Content-Type:\s*text\/plain;\s*charset=utf-8/i);
  const encoding = headers.match(/^Content-Transfer-Encoding:\s*(.*)$/mi)?.[1].trim().toLowerCase();
  const text = encoding === 'base64' ? Buffer.from(payload.replace(/\s/g, ''), 'base64').toString('utf8') : encoding === 'quoted-printable' ? quotedPrintable(payload) : payload;
  return { subject, text: text.replace(/\n$/, '') };
}

test('Recovery SMTP contract uses local transport, preserves tokens and fails safely', { timeout: 15000 }, async t => {
  const MailService = await mailService(), original = { ...process.env };
  try {
    for (const key of Object.keys(process.env)) if (/^(SMTP_|PASSWORD_RESET_)/.test(key)) delete process.env[key];
    Object.assign(process.env, { NODE_ENV: 'test', SMTP_HOST: '127.0.0.1', SMTP_FROM: 'test-only@example.invalid', PASSWORD_RESET_URL: 'https://test-only.invalid/reset?source=stage2' });
    await t.test('code and reset-link email deliver to exactly the requested recipient', async () => {
      const s = await smtp(); process.env.SMTP_PORT = String(s.port);
      try {
        const service = new MailService(); await service.sendPasswordCode('recipient@example.invalid', '123456');
        await service.sendPasswordReset('recipient@example.invalid', 'TEST_ONLY_RESET_TOKEN');
        assert.equal(s.messages.length, 2); assert.equal(s.recipients.length, 2);
        assert.ok(s.recipients.every(line => line === 'RCPT TO:<recipient@example.invalid>'));
        const decoded = s.messages.map(decodeMail);
        assert.equal(decoded[0].subject, 'GlowMe — Mã xác nhận đặt lại mật khẩu');
        assert.equal(decoded[0].text, 'Mã xác nhận đặt lại mật khẩu GlowMe của bạn là: 123456\n\nMã có hiệu lực trong 10 phút và chỉ dùng một lần. Không chia sẻ mã này với bất kỳ ai.\nNếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.');
        assert.equal(decoded[1].subject, 'GlowMe — Đặt lại mật khẩu');
        assert.equal(decoded[1].text, 'Yêu cầu đặt lại mật khẩu GlowMe. Liên kết có hiệu lực trong 15 phút:\nhttps://test-only.invalid/reset?source=stage2&token=TEST_ONLY_RESET_TOKEN\nNếu không yêu cầu, bạn có thể bỏ qua email này.');
        for (const message of decoded) {
          assert.doesNotMatch(message.subject + '\n' + message.text, /Hẹn\s*Xinh|Beauty\s*Book|\uFFFD/i);
        }
      } finally { await s.close(); }
    });
    await t.test('branding preserves reset URL query, fragment and exact encoded token bytes', async () => {
      const s = await smtp(), originalUrl = process.env.PASSWORD_RESET_URL; process.env.SMTP_PORT = String(s.port);
      try {
        const token = 'TEST_ONLY_+/=&?#%token', url = 'https://test-only.invalid/reset?source=stage6&token=previous#confirm';
        process.env.PASSWORD_RESET_URL = url;
        await new MailService().sendPasswordReset('recipient@example.invalid', token);
        const message = decodeMail(s.messages[0]), link = message.text.split('\n').find(line => line.startsWith('https://'));
        const expected = new URL(url); expected.searchParams.set('token', token);
        assert.equal(link, expected.href); assert.equal(new URL(link).searchParams.get('token'), token);
        assert.equal(new URL(link).hash, '#confirm'); assert.equal(new URL(link).searchParams.get('source'), 'stage6');
        assert.equal(message.subject, 'GlowMe — Đặt lại mật khẩu'); assert.equal(s.recipients[0], 'RCPT TO:<recipient@example.invalid>');
      } finally { process.env.PASSWORD_RESET_URL = originalUrl; await s.close(); }
    });
    await t.test('SMTP rejection hides provider diagnostics and does not report delivery', async () => {
      const s = await smtp(true); process.env.SMTP_PORT = String(s.port);
      try {
        await assert.rejects(new MailService().sendPasswordCode('recipient@example.invalid', '123456'), error => error.message === 'Recovery code email could not be delivered');
        await assert.rejects(new MailService().sendPasswordReset('recipient@example.invalid', 'TEST_ONLY_RESET_TOKEN'), error => error.message === 'Password recovery email could not be delivered');
        assert.equal(s.messages.length, 0);
      } finally { await s.close(); }
    });
    await t.test('production transport refuses a server without STARTTLS', async () => {
      const s = await smtp(); process.env.SMTP_PORT = String(s.port); process.env.NODE_ENV = 'production';
      try {
        await assert.rejects(new MailService().sendPasswordCode('recipient@example.invalid', '123456'));
        await assert.rejects(new MailService().sendPasswordReset('recipient@example.invalid', 'TEST_ONLY_RESET_TOKEN'));
        assert.equal(s.messages.length, 0); assert.equal(s.recipients.length, 0);
      } finally { await s.close(); process.env.NODE_ENV = 'test'; }
    });
    await t.test('missing configuration fails closed before delivery', async () => {
      delete process.env.SMTP_HOST;
      await assert.rejects(new MailService().sendPasswordCode('recipient@example.invalid', '123456'), /not configured/);
      await assert.rejects(new MailService().sendPasswordReset('recipient@example.invalid', 'TEST_ONLY_RESET_TOKEN'), /not configured/);
    });
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
    Object.assign(process.env, original);
  }
});
