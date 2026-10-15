import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs/operators';

// These storage-only columns replace child relations. Existing nested response
// objects are reconstructed by their services; scalar columns stay internal.
export const MERGED_COMPONENT_FIELDS = new Set<string>([
  "onboardingId",
  "onboardingCurrentStep",
  "onboardingCompletedSteps",
  "onboardingDraftData",
  "onboardingCreatedAt",
  "onboardingUpdatedAt",
  "bookingPolicyId",
  "bookingPolicyLeadTimeMinutes",
  "bookingPolicyBookingHorizonDays",
  "bookingPolicyCancellationHours",
  "bookingPolicyRescheduleHours",
  "bookingPolicyNoShowHandling",
  "bookingPolicyEarlyCheckInMinutes",
  "bookingPolicyGracePeriodMinutes",
  "bookingPolicyAllowWalkIn",
  "bookingPolicyAllowCounterBooking",
  "bookingPolicyDefaultBufferMinutes",
  "bookingPolicyOverbookingEnabled",
  "bookingPolicyMaxOverbookedSlots",
  "bookingPolicyDepositPolicy",
  "bookingPolicyConfirmedAt",
  "bookingPolicyCreatedAt",
  "bookingPolicyUpdatedAt",
  "marketingId",
  "marketingEmail",
  "marketingSms",
  "marketingPush",
  "marketingPersonalizedPromotions",
  "marketingCreatedAt",
  "marketingUpdatedAt",
  "cancellationPolicyId",
  "cancellationPolicyFreeCancelHours",
  "cancellationPolicyLateCancelFeePercent",
  "cancellationPolicyNoShowFeePercent",
  "cancellationPolicyRescheduleAllowedHours",
  "cancellationPolicyNotes",
  "cancellationPolicyUpdatedBy",
  "cancellationPolicyCreatedAt",
  "cancellationPolicyUpdatedAt",
  "guestContactId",
  "guestContactFullName",
  "guestContactPhone",
  "guestContactEmail",
  "guestContactCreatedAt"
]);

export function stripMergedComponentFields<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripMergedComponentFields) as T;
  if (value === null || typeof value !== 'object') return value;
  const prototype = Object.getPrototypeOf(value);
  // Preserve Decimal, Date, Buffer, StreamableFile and other response classes.
  if (prototype !== Object.prototype && prototype !== null) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !MERGED_COMPONENT_FIELDS.has(key))
    .map(([key, child]) => [key, stripMergedComponentFields(child)])) as T;
}

@Injectable()
export class MergedComponentResponseInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(map(stripMergedComponentFields));
  }
}
