import { apiRequest, assertApiSessionCurrent } from './client';
import type { SessionLease } from './client';

export const pushApi = {
  async register(installationId: string, token: string, lease: SessionLease, signal: AbortSignal) {
    assertApiSessionCurrent(lease);
    const result = await apiRequest<{ id: string; enabled: boolean }>('/notifications/push/devices', {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ installationId, token, platform: 'android' }),
    }, 'notification.self');
    assertApiSessionCurrent(lease); return result;
  },
  async remove(installationId: string, lease: SessionLease) {
    assertApiSessionCurrent(lease);
    await apiRequest(`/notifications/push/devices/${encodeURIComponent(installationId)}`, { method: 'DELETE' }, 'notification.self');
    assertApiSessionCurrent(lease);
  },
};
