import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { NativeTokens, SessionIdentity } from '../types/auth';
import { assertApiSessionCurrent, captureApiSession, isApiSessionCurrent, SessionChangedError } from '../api/client';
import type { SessionLease } from '../api/client';
import { CustomerSessionError, nativeTokens } from './customerSession';

export type StoredCustomerCredentials = Readonly<{ version: 1; tokens: NativeTokens; identity: SessionIdentity }>;
type Credentials = Readonly<{ tokens: NativeTokens; identity: SessionIdentity }>;
const SESSION_KEY = 'beautybook.customer.session';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPTIONS = Object.freeze({ keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
let queue: Promise<unknown> = Promise.resolve();
// Browser preview has no native keychain. Keep credentials only for this runtime.
let webMemory: string | null = null;
export class AuthStorageError extends Error {
  constructor() { super('Chưa truy cập được phiên đã lưu an toàn. Vui lòng thử lại.'); this.name = 'AuthStorageError'; }
}
function ordered<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.catch(() => undefined).then(work); queue = next; return next;
}
async function io<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch { throw new AuthStorageError(); }
}
function project(value: Credentials): StoredCustomerCredentials {
  const tokens = nativeTokens(value?.tokens);
  if (!value?.identity || !UUID.test(value.identity.userId) || value.identity.sessionId !== tokens.sessionId) throw new CustomerSessionError();
  return Object.freeze({ version: 1, tokens, identity: Object.freeze({ userId: value.identity.userId, sessionId: tokens.sessionId }) });
}
function decode(raw: string): StoredCustomerCredentials | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value) || !('version' in value) || value.version !== 1 || Object.keys(value).some(key => !['version', 'tokens', 'identity'].includes(key))) return null;
    return project(value as StoredCustomerCredentials);
  } catch { return null; }
}
const remove = async (): Promise<void> => {
  if (Platform.OS === 'web') webMemory = null;
  else await io(() => SecureStore.deleteItemAsync(SESSION_KEY, OPTIONS));
};
export async function saveAuthCredentials(value: Credentials, lease: SessionLease = captureApiSession()): Promise<void> {
  // Copy immediately so mutations during a queued operation cannot change the write.
  const raw = JSON.stringify(project(value));
  return ordered(async () => {
    assertApiSessionCurrent(lease);
    if (Platform.OS === 'web') webMemory = raw;
    else await io(() => SecureStore.setItemAsync(SESSION_KEY, raw, OPTIONS));
    assertApiSessionCurrent(lease);
  });
}
export async function loadAuthCredentials(lease: SessionLease = captureApiSession()): Promise<StoredCustomerCredentials | null> {
  return ordered(async () => {
    assertApiSessionCurrent(lease);
    const raw = Platform.OS === 'web' ? webMemory : await io(() => SecureStore.getItemAsync(SESSION_KEY, OPTIONS));
    assertApiSessionCurrent(lease);
    if (raw === null) return null;
    const value = decode(raw);
    if (!value) { await remove(); assertApiSessionCurrent(lease); }
    return value;
  });
}
export async function clearAuthCredentials(lease: SessionLease = captureApiSession()): Promise<boolean> {
  return ordered(async () => {
    if (!isApiSessionCurrent(lease)) return false;
    await remove();
    return isApiSessionCurrent(lease);
  });
}
export { SessionChangedError };
