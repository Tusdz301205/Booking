import type {NavigatorScreenParams} from '@react-navigation/native';
import type {RootTabParamList} from './RootTabs';
// Customer auth routes only; the mounted Customer navigator is migrated separately.
export type AuthReturnTo = 'account' | 'previous';
export type AuthStackParamList = {
  MainTabs: NavigatorScreenParams<RootTabParamList> | undefined;
  Login: { returnTo?: AuthReturnTo } | undefined;
  Register: { returnTo?: AuthReturnTo } | undefined;
  ForgotPassword: undefined;
  ResetPassword: { token?: string; requestId?: string; email?: string; expiresAt?: number; resendAt?: number } | undefined;
};
