import { BadRequestException, ConflictException } from '@nestjs/common';
import { BookingsController } from './bookings.controller';

describe('Customer booking request projection', () => {
  test('preserves pending request metadata without exposing actor internals', async () => {
    const request = { id: 'request', requestType: 'CANCEL', status: 'PENDING',
      reason: 'Cannot attend', reviewNote: null, expiresAt: '2026-09-21T10:00:00Z',
      createdAt: '2026-09-20T10:00:00Z', requestedBy: 'private-actor', reviewedBy: 'private-reviewer' };
    const service = { findOne: jest.fn().mockResolvedValue({ id: 'booking', status: 'CONFIRMED',
      internalNote: 'private', changeRequests: [request] }) };
    const access = { loadAndAssert: jest.fn().mockResolvedValue({}) };
    const controller = new BookingsController(service as never, access as never, {} as never,
      {} as never, {} as never, {} as never, {} as never);
    const result = await controller.findOne('booking', { id: 'customer', roles: ['CUSTOMER'],
      scopes: [{ code: 'CUSTOMER' }], sessionType: 'customer' } as any);
    expect(access.loadAndAssert).toHaveBeenCalledWith(expect.anything(), 'booking', 'booking:read:self');
    expect(result.changeRequests).toEqual([{ id: request.id, requestType: request.requestType,
      status: request.status, reason: request.reason, reviewNote: request.reviewNote,
      expiresAt: request.expiresAt, createdAt: request.createdAt, violationEvent: null }]);
    expect(result).not.toHaveProperty('internalNote');
  });
});

describe('BookingsController authenticated customer checkout', () => {
  const buildController = (profile: { id: string } | null = { id: 'customer-1' }) => {
    const bookingsService = {
      create: jest.fn().mockResolvedValue({ id: 'booking-1' }),
    };
    const prisma = {
      branch: { findUnique: jest.fn().mockResolvedValue({ id: 'branch', bookingPolicyId: 'policy', bookingPolicyAllowWalkIn: true, bookingPolicyAllowCounterBooking: true }) },
      user: { create: jest.fn() },
      customerProfile: {
        findUnique: jest.fn().mockResolvedValue(profile),
      },
    };
    const controller = new BookingsController(
      bookingsService as never,
      { assertCustomerCreate: jest.fn().mockResolvedValue('business-1'), rolesAtResource: jest.fn().mockReturnValue(['RECEPTIONIST']) } as never,
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    return { controller, bookingsService, prisma };
  };

  const counterUser = { id: 'receptionist-1', roles: ['RECEPTIONIST'] } as any;
  const counterRequest = {
    branchId: 'branch-1', serviceIds: ['service-1'],
    appointmentDate: '2099-07-22T09:00:00.000Z', guestName: 'Khách tại quầy', guestPhone: '0901234567',
  };

  it.each(['ONLINE_WEB', 'ONLINE_APP', 'ADMIN_CREATED'] as const)('rejects forged staff booking source %s before creating a guest', async (source) => {
    const { controller, bookingsService, prisma } = buildController();
    await expect(controller.create({ ...counterRequest, source }, counterUser)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(bookingsService.create).not.toHaveBeenCalled();
  });

  it.each(['WALK_IN', 'PHONE', 'STAFF_CREATED'] as const)('rejects disabled channel %s before creating a guest', async (source) => {
    const { controller, bookingsService, prisma } = buildController();
    prisma.branch.findUnique.mockResolvedValue({ id: 'branch', bookingPolicyId: 'policy', bookingPolicyAllowWalkIn: false, bookingPolicyAllowCounterBooking: false });
    await expect(controller.create({ ...counterRequest, source }, counterUser)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(bookingsService.create).not.toHaveBeenCalled();
  });


  it('reads merged channel scalars and preserves fallback for an absent component', async () => {
    const { controller, bookingsService, prisma } = buildController();
    prisma.branch.findUnique.mockResolvedValue({ id: 'branch-1', bookingPolicyId: null, bookingPolicyAllowWalkIn: null, bookingPolicyAllowCounterBooking: null } as any);
    await controller.create({ ...counterRequest, source: 'WALK_IN' }, counterUser);
    expect(prisma.branch.findUnique).toHaveBeenCalledWith({ where: { id: 'branch-1' }, select: { id: true, bookingPolicyId: true, bookingPolicyAllowWalkIn: true, bookingPolicyAllowCounterBooking: true } });
    expect(bookingsService.create).toHaveBeenCalledWith(expect.objectContaining({ source: 'WALK_IN' }), { authorizedCounter: true }, expect.objectContaining({ fullName: counterRequest.guestName }));
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('customer booking uses the authenticated profile and online source regardless of client fields', async () => {
    const { controller, bookingsService } = buildController();
    await controller.create({ ...counterRequest, source: 'STAFF_CREATED', customerId: 'someone-else' }, {
      id: 'customer-user', roles: ['CUSTOMER'], scopes: [{ code: 'CUSTOMER' }], sessionType: 'customer',
    } as any);
    expect(bookingsService.create).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'customer-1', source: 'ONLINE_WEB' }), { authorizedCounter: false });
  });

  it('preserves the mobile online booking source', async () => {
    const { controller, bookingsService } = buildController();
    await controller.create({ ...counterRequest, source: 'ONLINE_APP' }, {
      id: 'customer-user', roles: ['CUSTOMER'], scopes: [{ code: 'CUSTOMER' }], sessionType: 'customer',
    } as any);
    expect(bookingsService.create).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'customer-1', source: 'ONLINE_APP' }), { authorizedCounter: false });
  });

  it('keeps cancelled item status and historical service snapshot in the customer response', async () => {
    const { controller, bookingsService } = buildController();
    bookingsService.create.mockResolvedValue({ id: 'booking-1', branchId: 'branch-1', bookingServices: [{
      id: 'item-1', serviceId: 'service-1', status: 'CANCELLED', serviceNameSnapshot: 'Tên khi đặt', durationMinutes: 60, staffId: 'assigned-staff',
      priceAtBooking: 100000, service: { id: 'service-1', name: 'Tên đã đổi' },
    }] } as any);
    const result = await controller.createGuest(counterRequest, { id: 'customer-user', roles: ['CUSTOMER'], scopes: [{ code: 'CUSTOMER' }], sessionType: 'customer' } as any);
    expect(result.branchId).toBe('branch-1');
    expect(result.bookingServices[0]).toMatchObject({ status: 'CANCELLED', serviceNameSnapshot: 'Tên khi đặt', durationMinutes: 60, staffId: 'assigned-staff' });
  });

  it('reuses the booking service for an authenticated customer', async () => {
    const { controller, bookingsService, prisma } = buildController();
    const body = {
      branchId: 'branch-1',
      serviceIds: ['service-1'],
      comboId: undefined,
      appointmentDate: '2026-07-22T09:00:00.000Z',
      note: 'Cần phòng yên tĩnh',
      staffId: 'staff-1',
      guestName: 'Nguyễn An',
      guestPhone: '+84901234567',
    };

    await expect(controller.createGuest(body, {
      id: 'user-1',
      email: 'customer@example.com',
      roles: ['CUSTOMER'],
      scopes: [{ code: 'CUSTOMER' }], sessionType: 'customer',
      permissions: ['booking:create:self'],
    } as any)).resolves.toMatchObject({ id: 'booking-1' });

    expect(prisma.customerProfile.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { id: true },
    });
    expect(bookingsService.create).toHaveBeenCalledWith({
      branchId: 'branch-1',
      serviceIds: ['service-1'],
      comboId: undefined,
      appointmentDate: '2026-07-22T09:00:00.000Z',
      note: 'Cần phòng yên tĩnh',
      staffId: 'staff-1',
      customerId: 'customer-1',
      createdBy: 'user-1',
      source: 'ONLINE_WEB',
    });
  });

  it('rejects an authenticated account without a customer profile', async () => {
    const { controller, bookingsService } = buildController(null);

    await expect(
      controller.createGuest({
        branchId: 'branch-1',
        serviceIds: ['service-1'],
        appointmentDate: '2026-07-22T09:00:00.000Z',
        guestName: 'Nguyễn An',
        guestPhone: '+84901234567',
      }, {
        id: 'user-1',
        email: 'customer@example.com',
        roles: ['CUSTOMER'],
        scopes: [{ code: 'CUSTOMER' }], sessionType: 'customer',
        permissions: ['booking:create:self'],
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(bookingsService.create).not.toHaveBeenCalled();
  });
});
