import { randomInt } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';

export const newTestPaymentCode = () => 'GLOW' + randomInt(100_000_000).toString().padStart(8, '0');
export const isTestPaymentCode = (value: string) => /^(?:GLOW[0-9]{8}|WT[A-F0-9]{24})$/.test(value);
export const testPaymentCodes = (content: string) => [...new Set(content.toUpperCase().match(/\b(?:GLOW[0-9]{8}|WT[A-F0-9]{24})\b/g) ?? [])];

// A code collision rolls back the entire transaction before retrying, so the
// idempotency lookup and ledger state are always read again in a usable transaction.
export async function retryTestPaymentCode<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await work(); } catch (error) {
      const target = error instanceof Prisma.PrismaClientKnownRequestError ? error.meta?.target : undefined;
      if (attempt >= 7 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002'
        || !(Array.isArray(target) ? target.includes('code') : target === 'wallet_topups_code_key')) throw error;
    }
  }
}
