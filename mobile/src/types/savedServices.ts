import type { PublicPage } from './catalog';

export type SavedService = Readonly<{
  serviceId: string; createdAt: string;
  service: Readonly<{ id: string; branchId: string; categoryId: string; name: string; description: string | null; price: string; durationMinutes: number }>;
}>;
export type SavedServicePage = PublicPage<SavedService>;
export type SavedServiceStatus = Readonly<{ serviceId: string; saved: boolean | null }>;
export type SavedServiceStatuses = Readonly<{ items: readonly SavedServiceStatus[] }>;
export type SavedServiceAcknowledgement = Readonly<{ serviceId: string; saved: boolean }>;
