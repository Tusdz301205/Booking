import { randomUUID } from 'node:crypto';

// A contact snapshot never resolves or links a registered customer account.
export function guestContactSnapshot(contact?: { fullName: string; phone?: string | null; email?: string | null }) {
  if (!contact) return {};
  return {
    guestContactId: randomUUID(),
    guestContactFullName: contact.fullName,
    guestContactPhone: contact.phone ?? null,
    guestContactEmail: contact.email ?? null,
    guestContactCreatedAt: new Date(),
  };
}
