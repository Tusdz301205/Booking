import { createNavigationContainerRef } from '@react-navigation/native';
import type { RootStackParamList } from './RootStack';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import type { SessionLease } from '../api/client';
import { customerAuth } from '../context/customerAuth';
import { customerCan } from '../utils/customerSession';

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Only a current confirmed Guest transition may replace the Customer stack. */
export function createGuestRedirect(target: Pick<typeof navigationRef, 'isReady' | 'resetRoot'>, foreground: () => boolean) {
  let active = false, authenticated = false, pending: SessionLease | null = null;
  const observe = () => {
    if (!active) return;
    const snapshot = customerAuth.getSnapshot(), session = getApiSession();
    if (pending && !isApiSessionCurrent(pending)) pending = null;
    if (snapshot.phase === 'AUTHENTICATED' && session === snapshot.session && customerCan(session, 'account.self')) {
      authenticated = true; pending = null;
    } else if (snapshot.phase === 'GUEST' && session === null) {
      if (authenticated) { pending = captureApiSession(); authenticated = false; }
      if (pending && isApiSessionCurrent(pending) && foreground() && target.isReady()) {
        pending = null;
        target.resetRoot({ index: 0, routes: [{ name: 'Login' }] });
      }
    }
  };
  return Object.freeze({ observe, start: () => { active = true; observe(); }, stop: () => { active = false; } });
}
