import type { CapturedRecurringCreateInput, RecurringCreateOutcome, RecurringCreateReceipt } from './recurringCreate';

export type RecurringCheckoutError = Readonly<{ status: number; message: string; outcome: RecurringCreateOutcome }>;
export type RecurringCheckoutSnapshot = Readonly<{
  phase: 'IDLE' | 'SUBMITTING' | 'UNKNOWN' | 'REJECTED' | 'CREATED' | 'SUSPENDED'; locked: boolean;
  input: CapturedRecurringCreateInput | undefined; receipt: RecurringCreateReceipt | undefined;
  error: RecurringCheckoutError | null; retryAt: number | null;
}>;
