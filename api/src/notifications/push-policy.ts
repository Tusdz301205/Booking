export const PUSH_EVENTS = new Set([
  'WAITLIST_OFFERED',
  'BOOKING_CONFIRMED', 'BOOKING_REJECTED', 'BOOKING_CANCELLED',
  'BOOKING_CHANGE_APPROVED', 'BOOKING_CHANGE_REJECTED', 'BOOKING_CHANGE_EXPIRED', 'BOOKING_REMINDER',
]);
export const PUSH_CHANNEL = 'glowme-bookings';
export function pushEnabled() { return process.env.PUSH_ENABLED === 'true'; }
export function reminderKey(bookingId: string, startAt: Date) { return `BOOKING_REMINDER:${bookingId}:${startAt.toISOString()}`; }
export function pushMessage(input: { token: string; notificationId: string; userId: string; sessionId: string; title: string; body: string; ttlSeconds: number }) {
  const data = { notificationId: input.notificationId, userId: input.userId, sessionId: input.sessionId };
  return { message: {
    token: input.token, notification: { title: input.title, body: input.body },
    // Expo extracts custom notification content from data.body on Android.
    data: { ...data, body: JSON.stringify(data), title: input.title, message: input.body, channelId: PUSH_CHANNEL, tag: input.notificationId },
    android: { priority: 'HIGH', ttl: `${Math.max(0, Math.min(86400, input.ttlSeconds))}s`,
      notification: { channel_id: PUSH_CHANNEL, tag: input.notificationId, sound: 'default' } },
  } };
}
