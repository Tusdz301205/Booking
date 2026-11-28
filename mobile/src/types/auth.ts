export type CustomerUser = Readonly<{ id: string; email: string; fullName: string }>;
export type CustomerScope = Readonly<{ role: 'CUSTOMER'; businessId: null; branchId: null; expiresAt: string | null }>;
export type CustomerContext = Readonly<{
  user: CustomerUser;
  sessionId: string;
  workspace: 'CUSTOMER';
  onboardingRequired: false;
  scopes: readonly CustomerScope[];
}>;
export type NativeTokens = Readonly<{ accessToken: string; refreshToken: string; expiresIn: number; sessionId: string }>;
export type CustomerSession = CustomerContext & NativeTokens;
// Registration acknowledges the new account. A separate Customer login creates its session.
export type CustomerRegistration = Readonly<{ accepted: true; requestId: string; expiresIn: number; resendAfter: number }>;
export type SessionIdentity = Readonly<{ userId: string; sessionId: string }>;
