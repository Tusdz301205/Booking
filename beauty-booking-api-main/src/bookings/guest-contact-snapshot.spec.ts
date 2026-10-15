import { guestContactSnapshot } from './guest-contact-snapshot';

describe('merged guest contact snapshot', () => {
  it('does not create contact data for ordinary account bookings', () => {
    expect(guestContactSnapshot()).toEqual({});
  });
  it('keeps counter contact data as an independent snapshot with nullable details', () => {
    const row = guestContactSnapshot({ fullName: 'Guest', phone: '0900000000' });
    expect(row).toMatchObject({ guestContactFullName: 'Guest', guestContactPhone: '0900000000', guestContactEmail: null });
    expect(row.guestContactId).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.guestContactCreatedAt).toBeInstanceOf(Date);
    expect(row).not.toHaveProperty('customerId');
    expect(guestContactSnapshot({ fullName: 'Guest' }).guestContactId).not.toBe(row.guestContactId);
  });
});
