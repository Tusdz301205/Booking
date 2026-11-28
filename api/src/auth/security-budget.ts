import { HttpException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client.js';

export function securityHash(namespace: string, identity: string) {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Security budget secret is not configured');
  return createHmac('sha256', secret).update(namespace + '\0' + identity).digest('hex');
}

// Must run outside a failing credential transaction so failed attempts commit.
// One atomic SQL operation gives every API process the same account budget.
export async function consumeSecurityBudget(client: PrismaClient, namespace: string, identity: string, limit: number, windowSeconds: number) {
  const id = securityHash(namespace, identity);
  const [row] = await client.$queryRaw<{ attempts: number }[]>`
    INSERT INTO security_budgets(id, attempts, expires_at)
    VALUES (${id}, 1, clock_timestamp() + make_interval(secs => ${windowSeconds}::integer))
    ON CONFLICT (id) DO UPDATE SET
      attempts = CASE WHEN security_budgets.expires_at <= clock_timestamp() THEN 1 ELSE LEAST(security_budgets.attempts + 1, ${limit + 1}) END,
      expires_at = CASE WHEN security_budgets.expires_at <= clock_timestamp() THEN clock_timestamp() + make_interval(secs => ${windowSeconds}::integer) ELSE security_budgets.expires_at END
    RETURNING attempts`;
  if (!row || row.attempts > limit) throw new HttpException('Too many attempts; try again later', 429);
}
