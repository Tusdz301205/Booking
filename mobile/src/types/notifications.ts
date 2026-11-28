import type { PageQuery, PublicPage } from './catalog';

export const NOTIFICATION_TYPES = Object.freeze([
  'WAITLIST_OFFERED', 'CHAT_MESSAGE', 'BOOKING_CREATED', 'BOOKING_REMINDER', 'BOOKING_CONFIRMED', 'BOOKING_REJECTED', 'BOOKING_CANCELLED', 'BOOKING_CHECKED_IN', 'BOOKING_COMPLETED', 'BOOKING_NO_SHOW', 'BOOKING_EXPIRED',
  'BOOKING_CHANGE_REQUESTED', 'BOOKING_CHANGE_APPROVED', 'BOOKING_CHANGE_REJECTED', 'BOOKING_CHANGE_EXPIRED', 'BUSINESS_REVIEWED', 'BRANCH_REVIEWED',
  'LIVE_LAB_TOPUP_PENDING', 'LIVE_LAB_TOPUP_SUCCESS', 'LIVE_LAB_TOPUP_EXPIRED', 'LIVE_LAB_TOPUP_REVIEW',
  'SIMULATED_WALLET_TOPUP', 'BOOKING_LIVE_LAB_REFUNDED', 'BOOKING_WALLET_REFUNDED',
  'BUSINESS_WITHDRAWAL_UPDATED', 'SIMULATED_SETTLEMENT_CREATED', 'SIMULATED_SETTLEMENT_COMPLETED',
  'BRANCH_CHANGE_SUBMITTED', 'BRANCH_CHANGE_REVIEWED', 'BRANCH_CHANGE_WITHDRAWN',
] as const);
export type NotificationType = typeof NOTIFICATION_TYPES[number];
export type NotificationState = 'all' | 'unread' | 'read';
export type NotificationQuery = PageQuery & Readonly<{ state?: NotificationState }>;
export type CustomerNotificationTarget = Readonly<{ kind: 'WAITLIST'; id: string } | { kind: 'CHAT'; id: string } | { kind: 'BOOKING'; id: string } | { kind: 'CHANGE_REQUEST'; id: string; bookingId: string }>;
export type CustomerNotification = Readonly<{
  id: string; type: NotificationType; title: string; body: string; createdAt: string; readAt: string | null; isRead: boolean;
  target: CustomerNotificationTarget | null;
}>;
export type CustomerNotificationPage = PublicPage<CustomerNotification> & Readonly<{ unreadCount: number }>;
