import { lastValueFrom, of } from 'rxjs';
import { Prisma } from '@prisma/client';
import { MERGED_COMPONENT_FIELDS, MergedComponentResponseInterceptor, stripMergedComponentFields } from './merged-component-response.interceptor';

describe('merged component response boundary', () => {
  it('removes all storage scalars recursively while preserving original nested API shapes', () => {
    const hidden = Object.fromEntries([...MERGED_COMPONENT_FIELDS].map(key => [key, 'private']));
    const original = { id: 'branch', ...hidden, bookingPolicy: { allowWalkIn: true }, onboardingProgress: { currentStep: 2 },
      nested: [{ customer: { id: 'customer', ...hidden, marketingPreferences: { emailMarketing: false } } }] };
    expect(stripMergedComponentFields(original)).toEqual({ id: 'branch', bookingPolicy: { allowWalkIn: true }, onboardingProgress: { currentStep: 2 },
      nested: [{ customer: { id: 'customer', marketingPreferences: { emailMarketing: false } } }] });
    expect(original).toHaveProperty('onboardingDraftData', 'private');
  });
  it('does not change financial, date or binary serialization', () => {
    const amount = new Prisma.Decimal('123.45');
    const date = new Date(); const buffer = Buffer.from('file');
    const actual = stripMergedComponentFields({ amount, date, buffer });
    expect(actual.amount).toBe(amount); expect(actual.date).toBe(date); expect(actual.buffer).toBe(buffer);
  });
  it('sanitizes the actual interceptor response including cached object envelopes', async () => {
    const interceptor = new MergedComponentResponseInterceptor();
    const result = await lastValueFrom(interceptor.intercept({} as any, { handle: () => of({ data: { guestContactPhone: 'private', id: 'booking' } }) }));
    expect(result).toEqual({ data: { id: 'booking' } });
  });
});
