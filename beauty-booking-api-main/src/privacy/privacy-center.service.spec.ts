import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../prisma/prisma.service';
import { PrivacyCenterService } from './privacy-center.service';
import type { SensitiveDataCipherService } from './sensitive-data-cipher.service';

describe('PrivacyCenterService export isolation', () => {
  test.each([false, true])('every exported domain (existing preference=%s) is filtered by the authenticated customer or user', async present => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          email: 'customer@example.com',
        }),
      },
      booking: { findMany: jest.fn().mockResolvedValue([]) },
      review: { findMany: jest.fn().mockResolvedValue([]) },
      notification: { findMany: jest.fn().mockResolvedValue([]) },
      dataSubjectRequest: { findMany: jest.fn().mockResolvedValue([]) },
      customerProfile: { findUnique: jest.fn().mockResolvedValue(present ? {
        marketingId: 'preference-1', marketingEmail: true, marketingSms: false,
        marketingPush: false, marketingPersonalizedPromotions: true,
        marketingUpdatedAt: new Date('2025-02-01'),
      } : null) },
    } as unknown as PrismaService;
    const service = new PrivacyCenterService(
      prisma,
      { decrypt: jest.fn() } as unknown as SensitiveDataCipherService,
      { get: jest.fn() } as unknown as ConfigService,
    );

    const payload = await (
      service as unknown as {
        buildExportPayload(
          customerId: string,
          userId: string,
        ): Promise<Record<string, unknown>>;
      }
    ).buildExportPayload('customer-1', 'user-1');

    expect(prisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-1' } }),
    );
    expect(prisma.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { customerId: 'customer-1' } }),
    );
    expect(prisma.review.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { customerId: 'customer-1' } }),
    );
    expect(prisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1' } }),
    );
    expect(prisma.dataSubjectRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { customerId: 'customer-1' } }),
    );
    expect(prisma.customerProfile.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'customer-1' } }),
    );
    expect(payload).toMatchObject({
      formatVersion: 'beautybook-privacy-export-v1',
      bookings: [],
    });
    expect(payload).not.toHaveProperty('consultationSubmissions');
    expect(payload).not.toHaveProperty('healthRecords');
    expect(payload.marketingPreferences).toEqual(present ? { emailMarketing: true, smsMarketing: false, pushMarketing: false, personalizedPromotions: true, updatedAt: new Date('2025-02-01') } : { emailMarketing: false, smsMarketing: false, pushMarketing: false, personalizedPromotions: false });
  });
});


const user = { id: 'user-1', email: 'a@b.com', roles: ['CUSTOMER'], scopes: [{ code: 'CUSTOMER' }], sessionType: 'customer' } as const;
function marketingSetup(present = true) {
  let profile = {
    id: 'customer-1', updatedAt: new Date('2024-01-01'),
    user: { email: 'a@b.com', fullName: 'Customer', createdAt: new Date('2024-01-01') },
    marketingId: present ? 'preference-1' : null,
    marketingCreatedAt: present ? new Date('2025-01-01') : null,
    marketingUpdatedAt: present ? new Date('2025-02-01') : null,
    marketingEmail: present, marketingSms: false, marketingPush: present, marketingPersonalizedPromotions: false,
  };
  const prisma = {
    customerProfile: {
      findUnique: jest.fn().mockImplementation(async () => ({ ...profile })),
      findUniqueOrThrow: jest.fn().mockImplementation(async () => ({ ...profile })),
      update: jest.fn().mockImplementation(async ({ data }) => (profile = { ...profile, ...data })),
    },
    booking: { count: jest.fn().mockResolvedValue(3) },
    dataSubjectRequest: { findMany: jest.fn().mockResolvedValue([]) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn().mockImplementation(async run => run(prisma)),
  };
  return { prisma, service: new PrivacyCenterService(prisma as any, {} as any, {} as any) };
}

describe('Merged marketing preferences', () => {
  it('maps selected scalars into the exact existing preference and center shapes', async () => {
    const { service, prisma } = marketingSetup();
    const expected = { emailMarketing: true, smsMarketing: false, pushMarketing: true, personalizedPromotions: false, updatedAt: new Date('2025-02-01') };
    expect(await service.getMarketingPreferences(user as any)).toEqual(expected);
    expect((await service.center(user as any)).sections.marketing).toEqual(expected);
    expect(prisma.customerProfile.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'customer-1' }, select: expect.objectContaining({ marketingId: true, marketingUpdatedAt: true }) }));
  });

  it('returns opt-out defaults and null timestamp when the component is absent', async () => {
    const { service } = marketingSetup(false);
    const expected = { emailMarketing: false, smsMarketing: false, pushMarketing: false, personalizedPromotions: false, updatedAt: null };
    expect(await service.getMarketingPreferences(user as any)).toEqual(expected);
    expect((await service.center(user as any)).sections.marketing).toEqual(expected);
  });

  test.each([true, false])('updates consent and preserves independent identity/creation timestamps (present=%s)', async present => {
    const { service, prisma } = marketingSetup(present);
    const input = { emailMarketing: false, smsMarketing: true, pushMarketing: false, personalizedPromotions: true };
    const result = await service.updateMarketingPreferences(input, user as any);
    expect(result).toEqual({ ...input, updatedAt: expect.any(Date) });
    const data = prisma.customerProfile.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ marketingId: present ? 'preference-1' : expect.any(String), marketingCreatedAt: present ? new Date('2025-01-01') : expect.any(Date), updatedAt: new Date('2024-01-01') });
    expect(data).not.toHaveProperty('emailMarketing');
    expect(prisma.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ entityType: 'MarketingPreference', entityId: 'customer-1', newData: result }) });
    await service.updateMarketingPreferences(input, user as any);
    expect(prisma.customerProfile.update.mock.calls[1][0].data.marketingId).toBe(data.marketingId);
    expect(prisma.customerProfile.update.mock.calls[1][0].data.marketingCreatedAt).toEqual(data.marketingCreatedAt);
  });
});
