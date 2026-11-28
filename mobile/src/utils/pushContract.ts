export type PushIntent = Readonly<{ notificationId: string; userId: string; sessionId: string }>;
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
export function pushIntent(value: unknown): PushIntent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  return uuid(data.notificationId) && uuid(data.userId) && uuid(data.sessionId)
    ? Object.freeze({ notificationId: data.notificationId, userId: data.userId, sessionId: data.sessionId }) : null;
}
export function pushMatchesSession(intent: PushIntent | null, session: { user: { id: string }; sessionId: string } | null) {
  return Boolean(intent && session && intent.userId === session.user.id && intent.sessionId === session.sessionId);
}
