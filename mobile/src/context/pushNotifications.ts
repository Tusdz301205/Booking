import { AppState, Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import { customerAuth } from './customerAuth';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { pushApi } from '../api/push';
import { notificationsApi } from '../api/notifications';
import { navigationRef } from '../navigation/navigationRef';
import { pushIntent, pushMatchesSession } from '../utils/pushContract';
import type { PushIntent } from '../utils/pushContract';

type NativeNotifications = typeof import('expo-notifications');
type Snapshot = Readonly<{ phase: 'OFF' | 'UNAVAILABLE' | 'DENIED' | 'REGISTERING' | 'READY' | 'ERROR'; message: string }>;
let snapshot: Snapshot = Object.freeze({ phase: 'OFF', message: 'Đăng nhập để nhận nhắc lịch và cập nhật lịch hẹn.' });
const listeners = new Set<() => void>();
const channelId = 'glowme-bookings', installationKey = 'glowme.push.installation';
let lifecycle = 0;
let native: NativeNotifications | null = null, active = false, pending: PushIntent | null = null, opening = false;
let flight: Promise<void> | null = null, again = false, controller: AbortController | null = null, registeredKey = '';
let nativeCleanup: (() => void) | null = null, installation: Promise<string> | null = null;
const supported = () => Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient && Constants.expoConfig?.extra?.pushEnabled === true;
const authenticated = () => customerAuth.getSnapshot().phase === 'AUTHENTICATED' && customerAuth.getSnapshot().session === getApiSession() && Boolean(getApiSession());
function publish(phase: Snapshot['phase'], message: string) { snapshot = Object.freeze({ phase, message }); for (const listener of listeners) listener(); }
async function installationId() {
  if (!installation) installation = (async () => {
    const stored = await SecureStore.getItemAsync(installationKey);
    if (stored && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(stored)) return stored;
    const id = randomUUID(); await SecureStore.setItemAsync(installationKey, id, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }); return id;
  })().catch(error => { installation = null; throw error; });
  return installation;
}
async function register(ask: boolean) {
  if (!active || !supported() || !authenticated() || AppState.currentState !== 'active') return;
  const version = lifecycle, lease = captureApiSession(), session = getApiSession()!, current = () => active && version === lifecycle && authenticated() && isApiSessionCurrent(lease);
  try {
    const notifications = native ?? await import('expo-notifications'); if (!current()) return; native = notifications;
    await notifications.setNotificationChannelAsync(channelId, { name: 'Lịch hẹn GlowMe', importance: notifications.AndroidImportance.HIGH });
    if (!current()) return;
    let permission = await notifications.getPermissionsAsync();
    if (!current()) return;
    if (!permission.granted && ask && permission.canAskAgain) permission = await notifications.requestPermissionsAsync();
    if (!current()) return;
    if (!permission.granted) {
      registeredKey = ''; publish('DENIED', 'Chưa được cấp quyền thông báo. Bạn có thể bật trong cài đặt điện thoại.');
      const id = await installationId(); if (current()) await pushApi.remove(id, lease); return;
    }
    const token = await notifications.getDevicePushTokenAsync(); if (!current()) return;
    if (token.type !== 'android' || typeof token.data !== 'string') throw new Error('No Android token');
    const key = `${session.user.id}:${session.sessionId}:${token.data}`;
    if (registeredKey === key) { publish('READY', 'Đã bật thông báo cập nhật và nhắc lịch.'); return; }
    publish('REGISTERING', 'Đang bật thông báo lịch hẹn…');
    const id = await installationId(); if (!current()) return;
    controller = new AbortController();
    const result = await pushApi.register(id, token.data, lease, controller.signal); if (!current()) return;
    if (!result.enabled) { publish('UNAVAILABLE', 'Dịch vụ thông báo đang được cấu hình.'); return; }
    registeredKey = key; publish('READY', 'Đã bật thông báo cập nhật và nhắc lịch.');
  } catch { if (current()) publish('ERROR', 'Chưa bật được thông báo. Kiểm tra mạng rồi thử lại.'); }
}
function sync(ask = false) {
  if (flight) { again = true; return flight; }
  flight = register(ask).finally(() => { flight = null; if (again) { again = false; void sync(); } }); return flight;
}
async function flush() {
  if (!active || opening || !pending || AppState.currentState !== 'active' || !navigationRef.isReady()) return;
  const auth = customerAuth.getSnapshot(), session = getApiSession();
  if (auth.phase === 'GUEST') { navigationRef.navigate('Login', { returnTo: 'previous' }); return; }
  if (!authenticated() || !session) return;
  const intent = pending;
  if (intent.userId !== session.user.id) { pending = null; void native?.clearLastNotificationResponseAsync(); return; }
  const lease = captureApiSession(); opening = true;
  try {
    // Resolve the owned notification on the server; payloads never carry URLs
    // or an executable navigation destination.
    const notification = await notificationsApi.markRead(intent.notificationId, lease);
    if (!active || !isApiSessionCurrent(lease) || !authenticated() || pending !== intent || AppState.currentState !== 'active' || !navigationRef.isReady()) return;
    const target = notification.target;
    if (target?.kind === 'WAITLIST') navigationRef.navigate('MainTabs', {screen:'LichHen',params:{screen:'Waitlist',params:{entryId:target.id}}});
    else if (target?.kind === 'BOOKING') navigationRef.navigate('MainTabs', { screen: 'LichHen', params: { screen: 'AppointmentDetail', params: { id: target.id } } });
    else if (target?.kind === 'CHANGE_REQUEST') navigationRef.navigate('MainTabs', { screen: 'LichHen', params: { screen: 'ChangeRequestDetail', params: { id: target.id, expectedBookingId: target.bookingId } } });
    pending = null; await native?.clearLastNotificationResponseAsync();
  } catch { /* Retain the intent for the next foreground/network retry. */ }
  finally { opening = false; }
}
export const pushNotifications = {
  getSnapshot: () => snapshot,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  retry: () => { void flush(); return sync(true); },
  flush: () => { void flush(); },
  start() {
    if (active) return () => {};
    active = true; const version = ++lifecycle, alive = () => active && lifecycle === version;
    const observe = () => {
      if (!alive()) return;
      if (!authenticated()) { registeredKey = ''; controller?.abort(); publish('OFF', 'Đăng nhập để nhận nhắc lịch và cập nhật lịch hẹn.'); }
      else if (!supported()) publish('UNAVAILABLE', 'Thông báo chưa sẵn sàng trên bản cài này.');
      else void sync(true);
      void flush();
    };
    const offAuth = customerAuth.subscribe(observe), app = AppState.addEventListener('change', state => { if (state === 'active') observe(); });
    if (supported()) void import('expo-notifications').then(notifications => {
      if (!alive()) return; native = notifications;
      notifications.setNotificationHandler({ handleNotification: async notification => {
        const show = alive() && authenticated() && pushMatchesSession(pushIntent(notification.request.content.data), getApiSession());
        return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
      } });
      const response = notifications.addNotificationResponseReceivedListener(event => { if (!alive()) return; pending = pushIntent(event.notification.request.content.data); void flush(); });
      const token = notifications.addPushTokenListener(() => { if (alive()) { registeredKey = ''; void sync(); } });
      nativeCleanup = () => { response.remove(); token.remove(); };
      const initial = notifications.getLastNotificationResponse(); if (initial) pending = pushIntent(initial.notification.request.content.data);
      observe();
    }).catch(() => { if (alive()) publish('ERROR', 'Chưa khởi tạo được thông báo trên thiết bị.'); });
    observe();
    return () => { if (!alive()) return; active = false; controller?.abort(); nativeCleanup?.(); nativeCleanup = null; offAuth(); app.remove(); };
  },
};
