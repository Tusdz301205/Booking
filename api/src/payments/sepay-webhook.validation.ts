import { BadRequestException, PayloadTooLargeException, ServiceUnavailableException, UnauthorizedException, UnsupportedMediaTypeException } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

export const SEPAY_BODY_LIMIT = 32768;
export type SePayConfiguration = { environment: 'test' | 'live'; secret: string; gateway: string; accountNumber: string };

/** No default bank, test credential or unauthenticated fallback on a public route. */
export function sepayConfiguration(env: NodeJS.ProcessEnv = process.env): SePayConfiguration {
  const environment = env.SEPAY_ENVIRONMENT;
  const secret = env.SEPAY_WEBHOOK_SECRET ?? '';
  const gateway = env.SEPAY_WEBHOOK_BANK_GATEWAY?.trim() ?? '';
  const accountNumber = env.SEPAY_WEBHOOK_ACCOUNT_NUMBER?.trim() ?? '';
  if (env.SEPAY_WEBHOOK_ENABLED !== 'true' || environment !== 'test'
    || secret.length < 32 || secret.length > 512 || secret !== secret.trim()
    || !/^[\p{L}\p{N} ._-]{2,100}$/u.test(gateway) || !/^[A-Za-z0-9_-]{3,64}$/.test(accountNumber)) {
    throw new ServiceUnavailableException('SePay webhook is not configured');
  }
  return { environment: environment as 'test' | 'live', secret, gateway, accountNumber };
}

export function verifySePaySignature(raw: Buffer | undefined, headers: IncomingHttpHeaders, config: SePayConfiguration, now = Date.now()): Buffer {
  const contentType = headers['content-type'];
  if (typeof contentType !== 'string' || !/^application\/json(?:\s*;|\s*$)/i.test(contentType)
    || headers['content-encoding'] && headers['content-encoding'] !== 'identity') {
    throw new UnsupportedMediaTypeException('SePay requires uncompressed JSON');
  }
  if (!Buffer.isBuffer(raw)) throw new UnauthorizedException('SePay raw body is required');
  if (raw.length > SEPAY_BODY_LIMIT) throw new PayloadTooLargeException();
  const signature = headers['x-sepay-signature'], timestamp = headers['x-sepay-timestamp'];
  if (typeof signature !== 'string' || !/^sha256=[a-f0-9]{64}$/i.test(signature)
    || typeof timestamp !== 'string' || !/^[1-9][0-9]{9,10}$/.test(timestamp)
    || Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) throw new UnauthorizedException('Invalid SePay signature');
  const expected = createHmac('sha256', config.secret).update(timestamp + '.').update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) throw new UnauthorizedException('Invalid SePay signature');
  return raw;
}

function invalid(): never { throw new BadRequestException('Invalid SePay transaction'); }
function text(value: unknown, max: number, required = false): string | null {
  if (value === undefined || value === null) { if (required) return invalid(); return null; }
  if (typeof value !== 'string' || value.length > max || value.includes('\u0000') || required && !value.trim()) return invalid();
  return value;
}
function integer(value: unknown, positive = true): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (positive ? 1 : 0)) return invalid();
  return value;
}

export function parseSePayTransaction(raw: Buffer, config: SePayConfiguration, options: {allowReceiverMismatch?:boolean} = {}) {
  let body: unknown;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { return invalid(); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();
  const value = body as Record<string, unknown>;
  const providerTransactionId = BigInt(integer(value.id));
  const gateway = text(value.gateway, 100, true)!.trim();
  const accountNumber = text(value.accountNumber, 64, true)!;
  if (!options.allowReceiverMismatch && (gateway.toLocaleLowerCase('en-US') !== config.gateway.toLocaleLowerCase('en-US') || accountNumber !== config.accountNumber)) {
    throw new BadRequestException('SePay receiving account does not match');
  }
  const date = text(value.transactionDate, 19, true)!;
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(date)) return invalid();
  const transactionAt = new Date(date.replace(' ', 'T') + '+07:00');
  if (!Number.isFinite(+transactionAt) || new Date(+transactionAt + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ') !== date) return invalid();
  if (value.transferType !== 'in' && value.transferType !== 'out') return invalid();
  const transferType = value.transferType;
  const amountVnd = BigInt(integer(value.transferAmount));
  const content = text(value.content, 2000, true)!;
  const paymentCode = text(value.code, 128);
  const referenceCode = text(value.referenceCode, 255);
  const subAccount = text(value.subAccount, 128);
  const description = text(value.description, 4000);
  // Additional provider fields are intentionally tolerated. No client DTO is
  // applied to the signed provider payload, and no balance is trusted as a credit.
  const fingerprint = createHash('sha256').update(JSON.stringify({
    id: providerTransactionId.toString(), gateway: gateway.toLocaleLowerCase('en-US'), accountNumber,
    transactionAt: transactionAt.toISOString(), transferType, amountVnd: amountVnd.toString(), content, paymentCode, referenceCode, subAccount,
  })).digest('hex');
  return { environment: config.environment, providerTransactionId, gateway, accountNumber, transactionAt, transferType, amountVnd,
    content, paymentCode, referenceCode, subAccount, description, fingerprint,
    payloadSha256: createHash('sha256').update(raw).digest('hex'),
    status: transferType === 'in' ? 'REVIEW_REQUIRED' : 'IGNORED_OUTGOING' };
}
