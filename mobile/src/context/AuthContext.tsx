import React, { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { assertApiSessionCurrent, captureApiSession } from '../api/client';
import type { SessionLease } from '../api/client';
import type { CustomerUser } from '../types/auth';
import { customerCan } from '../utils/customerSession';
import { customerAuth } from './customerAuth';
import type { CustomerAuthSnapshot } from './customerAuth';

type ViewUser = CustomerUser & Readonly<{ workspace: 'CUSTOMER'; sessionId: string }>;
type AuthActions = ReturnType<typeof customerAuthActions>;
type AuthContextValue = AuthActions & Readonly<{
  phase: CustomerAuthSnapshot['phase'];
  isLoggedIn: boolean;
  isRestoring: boolean;
  isSubmitting: boolean;
  user: ViewUser | null;
  userName: string;
  error: string | null;
  canRetry: boolean;
  registeredEmail: string | null;
}>;
const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function customerAuthActions(lease: SessionLease) {
  const current = () => assertApiSessionCurrent(lease);
  return Object.freeze({
    clearError: () => { current(); customerAuth.clearError(); },
    login: async (email: string, password: string) => { current(); await customerAuth.login(email, password); },
    register: async (fullName: string, email: string, password: string) => {
      current();
      const requested = customerAuth.register(fullName, email, password), owner = captureApiSession();
      const receipt = await requested; assertApiSessionCurrent(owner); return receipt;
    },
    logout: async () => { current(); await customerAuth.logout(); },
    retryRestore: async () => { current(); await customerAuth.retry(); },
    updateName: (fullName: string) => { current(); customerAuth.updateName(fullName, lease); },
  });
}
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const snapshot = useSyncExternalStore(customerAuth.subscribe, customerAuth.getSnapshot, customerAuth.getSnapshot);
  useEffect(() => { void customerAuth.initialize().catch(() => { /* The immutable snapshot contains the recovery error. */ }); }, []);
  const lease = captureApiSession(), live = snapshot.phase === 'AUTHENTICATED' && customerCan(snapshot.session, 'account.self');
  const actions = useMemo(() => customerAuthActions(lease), [lease.generation, lease.userId, lease.sessionId]);
  const value = useMemo<AuthContextValue>(() => {
    const session = live ? snapshot.session : null;
    const user: ViewUser | null = session ? Object.freeze({ ...session.user, workspace: 'CUSTOMER', sessionId: session.sessionId }) : null;
    return Object.freeze({ ...actions, phase: snapshot.phase, isLoggedIn: live, isRestoring: snapshot.phase === 'RESTORING', isSubmitting: snapshot.phase === 'BUSY', user, userName: user?.fullName ?? '', error: snapshot.error, canRetry: snapshot.canRetry, registeredEmail: snapshot.registeredEmail });
  }, [snapshot, live, actions]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
