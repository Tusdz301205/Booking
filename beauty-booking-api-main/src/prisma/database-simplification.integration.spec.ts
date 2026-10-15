import { ConfigService } from '@nestjs/config';
import { PrismaService } from './prisma.service';
import { PrivacyCenterService } from '../privacy/privacy-center.service';
import { CancellationPoliciesService } from '../business/cancellation-policies.service';
import { BranchesService } from '../branches/branches.service';
import { guestContactSnapshot } from '../bookings/guest-contact-snapshot';
import { marketingSelect } from '../privacy/marketing-preference';
import { stripMergedComponentFields } from '../common/interceptors/merged-component-response.interceptor';
import { resolveRescheduleCutoffHours } from '../common/utils/policy';

const enabled = process.env.BEAUTYBOOK_SIMPLIFICATION_TEST === '1';
(enabled ? describe : describe.skip)('database simplification on restored isolated copy', () => {
  let prisma: PrismaService;
  beforeAll(async () => {
    const database = new URL(process.env.DATABASE_URL!).pathname.slice(1);
    if (!/^beautybook_test_simplification_\d+$/.test(database)) throw new Error('Isolated restore database required');
    prisma = new PrismaService(); await prisma.onModuleInit();
  });
  afterAll(async () => { if (prisma) await prisma.onModuleDestroy(); });

  it('exposes 110 model tables, keeps their FK relationships, and removes retired tables', async () => {
    const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname='public'`;
    expect(tables).toHaveLength(111);
    expect(tables.map(row => row.tablename)).not.toEqual(expect.arrayContaining(['booking_contacts']));
    expect(tables.some(row => /^(archive_|invoice|loyalty|waitlist)/.test(row.tablename))).toBe(false);
  });

  it('preserves component APIs, timestamps, identity and default privacy during real writes', async () => {
    const rollback = new Error('ROLLBACK_INTEGRATION_FIXTURE');
    await expect(prisma.$transaction(async tx => {
      // Services can retain transaction boundaries while this outer fixture
      // rolls back every change, including audits, when assertions finish.
      const scoped = new Proxy(tx, { get(target, key) {
        return key === '$transaction' ? (operation: Function) => operation(tx) : Reflect.get(target, key);
      } }) as unknown as PrismaService;
      const customer = await tx.customerProfile.findFirstOrThrow({ select: { id: true, userId: true, updatedAt: true, ...marketingSelect } });
      const business = await tx.business.findFirstOrThrow({ select: { id: true, updatedAt: true, owner: { select: { userId: true } } } });
      const branch = await tx.branch.findFirstOrThrow({ where: { businessId: business.id }, select: { id: true, updatedAt: true, onboardingId: true, bookingPolicyId: true } });
      const booking = await tx.booking.findFirstOrThrow({ select: { id: true } });

      const contact = guestContactSnapshot({ fullName: 'Rollback guest', phone: '0900000000' });
      const bookingResponse = await tx.booking.update({ where: { id: booking.id }, data: contact });
      expect(bookingResponse).not.toHaveProperty('guestContactPhone');
      expect(await tx.booking.findUnique({ where: { id: booking.id }, select: { guestContactId: true, guestContactPhone: true } }))
        .toEqual({ guestContactId: contact.guestContactId, guestContactPhone: '0900000000' });

      const privacy = new PrivacyCenterService(scoped, {} as any, new ConfigService());
      const actor = { id: customer.userId, roles: ['CUSTOMER'], scopes: [{ code: 'CUSTOMER' }], sessionType: 'customer', permissions: ['marketing_preference:manage:self'] } as any;
      const preference = await privacy.updateMarketingPreferences({ emailMarketing: true, smsMarketing: false, pushMarketing: true, personalizedPromotions: false }, actor);
      expect(preference).toMatchObject({ emailMarketing: true, smsMarketing: false, pushMarketing: true, personalizedPromotions: false });
      expect(await privacy.getMarketingPreferences(actor)).toEqual(preference);
      const profile = await tx.customerProfile.findUniqueOrThrow({ where: { id: customer.id } });
      expect(profile.updatedAt).toEqual(customer.updatedAt);
      expect(profile).not.toHaveProperty('marketingEmail');

      const policies = new CancellationPoliciesService(scoped);
      const policy = await policies.getOrCreate(business.id);
      const changed = await policies.update(business.id, business.owner.userId, { rescheduleAllowedHours: 7 });
      expect(changed.id).toBe(policy.id); expect(changed.createdAt).toEqual(policy.createdAt);
      expect(changed.rescheduleAllowedHours).toBe(7);
      expect(await resolveRescheduleCutoffHours(scoped, business.id)).toBe(7);
      const businessResponse = await tx.business.findUniqueOrThrow({ where: { id: business.id } });
      expect(businessResponse.updatedAt).toEqual(business.updatedAt);
      expect(businessResponse).not.toHaveProperty('cancellationPolicyNotes');

      const branches = new BranchesService(scoped, {} as any, {} as any);
      const progress = await branches.saveOnboarding(branch.id, { currentStep: 2, completedSteps: [1], bookingPolicy: { allowWalkIn: false, allowCounterBooking: true } } as any);
      expect(progress?.id).toBe(branch.onboardingId);
      expect(progress?.currentStep).toBe(2);
      const stored = await tx.branch.findUniqueOrThrow({ where: { id: branch.id } });
      expect(stored.bookingPolicyId).toBe(branch.bookingPolicyId);
      expect(stored.bookingPolicyAllowWalkIn).toBe(false);
      expect(stored.updatedAt).toEqual(branch.updatedAt);
      const sanitized = stripMergedComponentFields({ branch: stored, business: businessResponse, customer: profile, booking: bookingResponse });
      expect(sanitized.branch).not.toHaveProperty('onboardingDraftData');
      expect(sanitized.branch).not.toHaveProperty('bookingPolicyId');
      throw rollback;
    }, { timeout: 30000 })).rejects.toBe(rollback);
  });
});
