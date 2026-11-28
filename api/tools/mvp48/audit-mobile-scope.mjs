import layoutRoots from '../../tests/workspace.cjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ts = createRequire(path.join(layoutRoots.mobileRoot,'package.json'))('typescript');
const retired = /(?:^|\/)(?:operations|payments?|payment-intents?|refunds?|invoices?|ledger|wallet|vouchers?|loyalty|packages|ownership-transfers?|booking-messages|chat|conversations)(?:\/|$|\?|\.(?:[cm]?[jt]sx?|json)$)/i;
const role = /^(?:STAFF|OWNER|BUSINESS_OWNER|RECEPTIONIST|PLATFORM_ADMIN)$/;
const model = /^(?:Payment(?:Intent|Transaction|Method|Screen|Stack|s)?|Refund(?:Screen|s)?|Ledger(?:Entry|Screen)?|Invoice(?:Screen|s)?|BookingMessage|FinancialMetricsService|PriceAdjustment|StaffUser|StaffLogin)$/;
const operations = /^(?:Staff|Owner|Operations)(?:Stack|Tabs|Navigator|Login(?:Screen)?|Dashboard(?:Screen)?|Workspace(?:Screen)?)$/;
const actualTime = /^actual(?:Start|End|Duration|Execution)(?:At|Time|Minutes)?$/i;
const financeSdk = /stripe|paypal|razorpay|in-app-purchases|(?:^|[-/])iap(?:$|[-/])|payments?/i;
const dependencySections = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']);
const basename = value => value.replaceAll('\\', '/').split('/').at(-1).replace(/(?:\.d)?\.[cm]?[jt]sx?$/i, '').replace(/\.(?:native|ios|android|web)$/i, '');
const retiredTarget = value => value.replaceAll('\\', '/').split('/').some(part => model.test(basename(part)) || operations.test(basename(part)));

function value(node, constants = new Map()) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isIdentifier(node)) return constants.get(node.text);
  if (ts.isParenthesizedExpression(node)) return value(node.expression, constants);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = value(node.left, constants), b = value(node.right, constants); return a == null || b == null ? undefined : a + b;
  }
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(span => (value(span.expression, constants) ?? '${*}') + span.literal.text).join('');
}
const customerChatToken = text => text === 'CHAT' || /^(?:\.\.\/|\.\/)+api\/chat(?:\.[cm]?[jt]sx?)?$/.test(text) || /^\/chat\/customer\/conversations(?:\/\$\{\*\}(?:\/(?:messages|read|images)(?:\/\$\{\*\})?)?)?$/.test(text);
export function inspectSource(source, filename = 'input.tsx', {policy = 'historical'} = {}) {
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, filename.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS), found = new Map();
  const add = (node, category, token) => { const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1, item = { file: filename, line, category, token };
    found.set(`${line}:${category}:${token}`, item); };
  const constants=new Map();
  for(const statement of tree.statements)if(ts.isVariableStatement(statement)&&statement.declarationList.flags&ts.NodeFlags.Const)for(const declaration of statement.declarationList.declarations)if(ts.isIdentifier(declaration.name)&&declaration.initializer){const text=value(declaration.initializer);if(text!==undefined)constants.set(declaration.name.text,text);}
  const currentChat=policy==='current',walletFile=currentChat&&/\/src\/components\/Wallet\.tsx$/.test(filename.replaceAll('\\','/')),chatFile=currentChat&&/\/src\/api\/chat\.ts$/.test(filename.replaceAll('\\','/'));
  if (retired.test(filename.replaceAll('\\', '/'))&&!chatFile&&!walletFile || retiredTarget(filename)) found.set('retired-file', { file: filename, line: 1, category: 'retired-source-path', token: filename });
  for (const problem of tree.parseDiagnostics) found.set(`parse:${problem.start}`, { file: filename, line: tree.getLineAndCharacterOfPosition(problem.start ?? 0).line + 1, category: 'unparsed-source', token: ts.flattenDiagnosticMessageText(problem.messageText, ' ') });
  function walk(node) {
    if (ts.isIdentifier(node)) {
      if (role.test(node.text)) add(node, 'non-customer-role', node.text);
      if (model.test(node.text) && !(currentChat&&node.text==='Refund'&&/\/components\/BookingDeposit\.tsx$/.test(filename)) || operations.test(node.text)) add(node, 'retired-symbol', node.text);
      if (actualTime.test(node.text)) add(node, 'per-service-actual-time', node.text);
    }
    const text = value(node, constants);
    if (text !== undefined) {
      if (role.test(text)) add(node, 'non-customer-role', text);
      // Resolve the target name independently of its local import alias. The
      // same check covers string navigation targets and anonymous screen files.
      if (retiredTarget(text)) add(node, 'retired-screen-or-module', text);
      const route = text.startsWith('/') ? text : '/' + text;
      const chatAllowed=currentChat&&customerChatToken(text);
      const walletAllowed=currentChat&&((text==='/payments/bookings/'&&/\/components\/BookingDeposit\.tsx$/.test(filename))||/^(?:\.\.\/|\.\/)+(?:components\/)?Wallet$/.test(text)||text==='Wallet'||text==='REFUND'||/^\/wallet(?:\?page=.*|\/topups)$/.test(text)||/^\/payments\/bookings\/\$\{\*\}\/deposit(?:\/\$\{\*\})?$/.test(text));
      if (retired.test(route)&&!chatAllowed&&!walletAllowed) add(node, 'retired-route-or-module', text);
      // The preserved account route is named Messages. Only actual message API
      // paths are retired; the notification screen name remains valid.
      if (/\/(?:bookings\/[^/]+\/messages|messages)(?:\/|$|\?)/i.test(text)&&!chatAllowed) add(node, 'internal-message-api', text);
      if (/(?:booking-services|booking-items|bookings\/[^/]+\/(?:services|items))(?:\/[^/]*)*\/(?:start|complete)(?:$|\?)/i.test(route)) add(node, 'per-service-transition', text);
      if (actualTime.test(text)) add(node, 'per-service-actual-time', text);
      const walletUi=currentChat&&/\/src\/(?:components\/(?:Wallet|BookingDeposit)|utils\/(?:depositContract|walletContract))\.tsx?$/.test(filename.replaceAll('\\','/'));
      if (!walletUi&&/đã thanh toán|doanh thu|tiền cọc|hoàn tiền|nạp ví/i.test(text)) add(node, 'finance-ui', text);
    }
    ts.forEachChild(node, walk);
  }
  walk(tree); return [...found.values()];
}
export function inspectConfig(value, filename) {
  const findings = [];
  function walk(item, keys = []) {
    if (Array.isArray(item)) item.forEach((entry, i) => walk(entry, [...keys, String(i)]));
    else if (item && typeof item === 'object') for (const [key, entry] of Object.entries(item)) {
      if (role.test(key) || retiredTarget(key)) findings.push({ file: filename, category: 'retired-config-key', token: key });
      if (dependencySections.has(keys[0]) && financeSdk.test(key)) findings.push({ file: filename, category: 'finance-dependency', token: key });
      walk(entry, [...keys, key]);
    } else if (typeof item === 'string') {
      if (role.test(item) || retired.test(item.startsWith('/') ? item : '/' + item) || retiredTarget(item)) findings.push({ file: filename, category: 'retired-config', token: item });
      if ((keys.includes('plugins') || keys[0] === 'bundledDependencies' || keys[0] === 'bundleDependencies') && financeSdk.test(item)) findings.push({ file: filename, category: 'finance-plugin-or-bundled-dependency', token: item });
    }
  }
  walk(value); return findings;
}
export function auditMobile(workspace = root, {policy = 'current'} = {}) {
  const inventory = [], findings = [];
  function visit(directory) { for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) visit(target);
    else if (/\.(?:ts|tsx)$/.test(entry.name)) { const file = '../mobile/'+path.relative(layoutRoots.mobileRoot, target).replaceAll('\\', '/'), raw = fs.readFileSync(target);
      inventory.push({ path: file, sha256: createHash('sha256').update(raw).digest('hex') }); findings.push(...inspectSource(raw.toString('utf8'), file, {policy})); }
  } }
  visit(path.join(layoutRoots.mobileRoot,'src'));
  for (const name of ['package.json', 'app.json', 'tsconfig.json']) { const file = '../mobile/' + name, raw = fs.readFileSync(path.join(layoutRoots.mobileRoot,file.replace('../mobile/',''))); inventory.push({ path: file, sha256: createHash('sha256').update(raw).digest('hex') }); findings.push(...inspectConfig(JSON.parse(raw), file)); }
  const entrypoints = ['../mobile/App.tsx', '../mobile/index.ts', '../mobile/src/navigation/RootNavigator.tsx', '../mobile/src/navigation/RootTabs.tsx'].map(file => ({ path: file, present: fs.existsSync(path.join(layoutRoots.mobileRoot,file.replace('../mobile/',''))) }));
  // New entrypoints must be scanned as soon as Root integration introduces them.
  for (const entry of entrypoints.filter(item => item.present && !inventory.some(file => file.path === item.path))) { const raw = fs.readFileSync(path.join(layoutRoots.mobileRoot, entry.path.replace('../mobile/',''))); inventory.push({ path: entry.path, sha256: createHash('sha256').update(raw).digest('hex') }); findings.push(...inspectSource(raw.toString('utf8'), entry.path,{policy})); }
  return { status: findings.length ? 'FAIL' : 'PASS', scope: 'Current Mobile application source/config only; mounted Root/auth/navigation/native acceptance is separate', inventory, findings, entrypoints,
    policy,allowed: ['Staff is a booking resource, public detail and recurring assignment enum', ...(policy==='current'?['Customer booking chat, shared wallet top-ups and current booking deposit contracts are authorized; unrelated message, operations and finance APIs stay forbidden']:['Historical policy excludes internal chat']), 'Original external Zalo contact action/icon does not create internal messages'],
    limits: ['Static AST checks include decoded literals, static concatenations and template route structure; arbitrary runtime-computed strings require runtime integration checks.', 'Absence of an entrypoint is recorded, never treated as mounted Customer-only acceptance.'] };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { const report = auditMobile();
  process.stdout.write(JSON.stringify(report, null, 2) + '\n'); if (report.status !== 'PASS') process.exitCode = 1;
}
