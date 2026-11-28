import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectSource, inspectConfig, auditMobile } from './audit-mobile-scope.mjs';

test('current customer wallet scope allows named wallet and deposit contracts without admitting generic payment or operations APIs',()=>{
 const current={policy:'current'};
 for(const code of ["import Wallet from '../components/Wallet';", "api('/wallet?page=1');", "api('/wallet/topups');", 'api(`/payments/bookings/${id}/deposit`);', 'api(`/payments/bookings/${id}/deposit/${action}`);']) assert.deepEqual(inspectSource(code,'../mobile/src/components/BookingDeposit.tsx',current),[],code);
 for(const code of ["api('/payments');", "api('/refunds');", "api('/ledger');", "api('/payments/business/settlements');", "const role='PLATFORM_ADMIN';"]) assert.ok(inspectSource(code,'../mobile/src/screens/AccountScreen.tsx',current).length,code);
 assert.ok(inspectSource("const label='Doanh thu';",'../mobile/src/screens/AccountScreen.tsx',current).length);
 assert.deepEqual(inspectSource("const label='Số tiền cọc không hợp lệ.';",'../mobile/src/utils/walletContract.ts',current),[]);
});

test('required Staff resource/recurrence/public-detail and notification/external contact remain allowed', () => {
  const source = `type StaffProfile = { id: string }; const mode = 'SAME_STAFF'; const reason = 'STAFF_UNAVAILABLE';
    import StaffDetailScreen from './screens/StaffDetailScreen'; import MessagesScreen from './screens/MessagesScreen';
    const role = 'CUSTOMER'; const screen = 'Messages'; const api = '/notifications'; const icon = 'chatbubble-ellipses'; const contact = 'https://zalo.me/0123456789';`;
  assert.deepEqual(inspectSource(source), []);
});
test('current policy permits only Customer booking chat and still rejects other chat scopes or legacy message APIs',()=>{
 const allowed="import {chatApi} from '../api/chat'; const base='/chat/customer/conversations'; const kind='CHAT'; api(`${base}/${id}/messages`);";
 assert.deepEqual(inspectSource(allowed,'../mobile/src/api/chat.ts',{policy:'current'}),[]);
 assert.ok(inspectSource(allowed,'../mobile/src/api/chat.ts').length);
 for(const source of ["api('/chat/branch/conversations');","api('/chat/admin/conversations');","api('/messages');","api('/bookings/123/messages');","const role='BUSINESS_OWNER';","api('/payments');"]){assert.ok(inspectSource(source,'input.ts',{policy:'current'}).length,source);}
 assert.equal(auditMobile(undefined,{policy:'historical'}).status,'FAIL');
});
test('non-Customer role imports and operational shells are rejected without relying on comments', () => {
  for (const source of [`const role = 'STAFF';`, `const workspace = 'BUSINESS_OWNER';`, `const role = 'RECEPTIONIST';`, `const role = 'PLATFORM_ADMIN';`, `import OperationsNavigator from './operations/root';`, `import StaffLoginScreen from './staff/login';`, `import S from './screens/StaffLoginScreen';`, `import S from './screens/StaffLoginScreen/index';`, `import P from './screens/PaymentScreen.tsx';`, `navigate('OwnerDashboard');`]) assert.ok(inspectSource(source).length, source);
  assert.ok(inspectSource('export default () => null;', '../mobile/src/screens/StaffLoginScreen.tsx').some(item => item.category === 'retired-source-path'));
  assert.ok(inspectSource('export default () => null;', '../mobile/src/screens/StaffLoginScreen.native.tsx').some(item => item.category === 'retired-source-path'));
  assert.ok(inspectSource('export default () => null;', '../mobile/src/screens/StaffLoginScreen/index.tsx').some(item => item.category === 'retired-source-path'));
  assert.deepEqual(inspectSource(`// Historical STAFF/Payment code is not active.
    const role = 'CUSTOMER';`), []);
});
test('retired finance/chat API paths are found through decoded escapes, static concatenation and dynamic template slots', () => {
  for (const source of [`api('/payments');`, `api('/pay' + 'ments');`, String.raw`api('/pay\u006dents');`, 'api(`/bookings/${id}/payments`);', `const linking = 'chat/:id';`, `const client = '/booking-messages';`, `api('/bookings/123/messages');`, `api('/messages');`, `const label = 'Đã thanh toán';`, `import api from '../api/payments.ts';`]) assert.ok(inspectSource(source).length, source);
  assert.ok(inspectSource(String.raw`api('/pay\u006dents');`).some(item => item.token === '/payments'));
  assert.ok(inspectSource('export {};', '../mobile/src/operations/Root.ts').some(item => item.category === 'retired-source-path'));
  for (const source of [`type PaymentIntent = {id: string};`, `import { Refund } from './types';`, `const value: BookingMessage = x;`]) assert.ok(inspectSource(source).some(item => item.category === 'retired-symbol'));
});
test('per-unit execution transitions/actual times are rejected while planned slots and root COMPLETED status stay allowed', () => {
  for (const source of ['api(`/bookings/${bookingId}/services/${serviceId}/start`);', 'api(`/booking-services/${id}/complete`);', `api('/bookings/123/services/456/start');`, `const actualStartAt = 'time';`, `const data = { actualEndAt: 'time' };`]) assert.ok(inspectSource(source).length, source);
  assert.deepEqual(inspectSource(`const status = 'COMPLETED'; const data = { startAt: 'planned', endAt: 'planned' };`), []);
});
test('explicit finance dependencies and retired config links fail, current source inventory and pending Root boundaries are recorded', () => {
  assert.ok(inspectConfig({ dependencies: { '@stripe/stripe-react-native': 'x' } }, 'package.json').length);
  for (const section of ['devDependencies', 'optionalDependencies', 'peerDependencies']) assert.ok(inspectConfig({ [section]: { '@stripe/stripe-react-native': 'x' } }, 'package.json').some(item => item.category === 'finance-dependency'));
  assert.ok(inspectConfig({ expo: { plugins: ['@stripe/stripe-react-native'] } }, 'app.json').some(item => item.category === 'finance-plugin-or-bundled-dependency'));
  assert.ok(inspectConfig({ expo: { plugins: [['react-native-iap', { key: 'TEST ONLY' }]] } }, 'app.json').some(item => item.category === 'finance-plugin-or-bundled-dependency'));
  assert.ok(inspectConfig({ linking: { screens: { chat: 'chat/:id' } } }, 'app.json').length);
  assert.ok(inspectConfig({ linking: { screens: { OwnerDashboard: 'owner/:id' } } }, 'app.json').some(item => item.category === 'retired-config-key'));
  assert.deepEqual(inspectConfig({ dependencies: { expo: '57', 'expo-crypto': '57' }, expo: { scheme: 'beautybook' } }, 'package.json'), []);
  const current = auditMobile(); assert.equal(current.status, 'PASS', JSON.stringify(current.findings)); assert.ok(current.inventory.length > 100); assert.equal(current.findings.length, 0); assert.equal(current.entrypoints.length, 4);
});
