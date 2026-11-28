import { ApiError } from './requestError';

type TopUp = Readonly<{
  id: string; code: string; amountVnd: string; provider: 'SEPAY_LIVE'|'MOCK'|'SEPAY'|'SEPAY_TEST'; status: string; expiresAt: string;
  qrUrl: string | null; receiverSnapshot?: { accountName: string; bankCode: string; accountNumber: string };
  receipts: readonly { id: string; reviewReason: string | null }[];
}>;
type Transfer = Readonly<{
  id: string; kind: string; amountVnd: string; createdAt: string; reason: string;
  availableAfterVnd?: string | null; heldAfterVnd?: string | null;
}>;
export type WalletReply = Readonly<{
  internalTest: false; simulation?:boolean; topUpProvider?:'MOCK'|'SEPAY_LIVE'|'SEPAY_TEST'; topUpAvailable?: boolean;
  topUpLimits?: Readonly<{ minimum: string; maximum: string }> | null;
  wallet: Readonly<{ scope: 'LIVE_LAB'|'DEMO'; availableVnd: string; heldVnd: string }>;
  history: readonly Transfer[]; topUps: readonly TopUp[]; total: number;
}>;
const invalid = (): never => { throw new ApiError('Dữ liệu ví chưa hợp lệ. Hãy tải lại ví.', 502); };
const row = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : invalid();
const text = (value: unknown, max = 200): string => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f]/.test(value) ? value : invalid();
const amount = (value: unknown): string => typeof value === 'string' && /^[0-9]{1,19}$/.test(value) ? value : invalid();
const instant = (value: unknown): string => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)) ? value : invalid();
const flag = (value: unknown): boolean | undefined => value === undefined ? undefined : typeof value === 'boolean' ? value : invalid();
const rows = (value: unknown, maximum = 20): unknown[] => Array.isArray(value) && value.length <= maximum ? value : invalid();
const choice = (value: unknown, values: readonly string[]): string => typeof value === 'string' && values.includes(value) ? value : invalid();

/** Validate every value consumed by render before publishing any wallet data. */
export function parseWalletReply(value: unknown): WalletReply {
  const r = row(value), wallet = row(r.wallet);
  if (r.internalTest !== false || !['LIVE_LAB','DEMO'].includes(String(wallet.scope)) || !Number.isSafeInteger(r.total) || Number(r.total) < 0) invalid();
  const history = rows(r.history).map(value => {
    const item = row(value);
    const availableAfterVnd = item.availableAfterVnd == null ? item.availableAfterVnd : amount(item.availableAfterVnd);
    const heldAfterVnd = item.heldAfterVnd == null ? item.heldAfterVnd : amount(item.heldAfterVnd);
    if ((availableAfterVnd == null) !== (heldAfterVnd == null)) invalid();
    return Object.freeze({ id: text(item.id, 128), kind: choice(item.kind, ['TOPUP', 'HOLD', 'REFUND', 'RELEASE']), amountVnd: amount(item.amountVnd),
      createdAt: instant(item.createdAt), reason: item.reason === undefined ? '' : text(item.reason, 1000), availableAfterVnd, heldAfterVnd });
  });
  const topUps = rows(r.topUps).map(value => {
    const item = row(value);
    if (!(wallet.scope==='DEMO'?['SEPAY_LIVE','MOCK','SEPAY','SEPAY_TEST']:['SEPAY_LIVE']).includes(String(item.provider))) invalid();
    let qrUrl: string | null = null;
    if (item.qrUrl != null) {
      qrUrl = text(item.qrUrl, 4096);
      try { const url = new URL(qrUrl); if (url.protocol !== 'https:' || url.username || url.password) invalid(); } catch { invalid(); }
    }
    const receiver = item.receiverSnapshot == null ? undefined : row(item.receiverSnapshot);
    const receipts = item.receipts === undefined ? [] : rows(item.receipts, 100).map(value => {
      const receipt = row(value); return Object.freeze({ id: text(receipt.id, 128), reviewReason: receipt.reviewReason == null ? null : text(receipt.reviewReason, 1000) });
    });
    return Object.freeze({ id: text(item.id, 128), code: text(item.code, 128), amountVnd: amount(item.amountVnd), provider: item.provider as 'SEPAY_LIVE'|'MOCK'|'SEPAY'|'SEPAY_TEST',
      status: choice(item.status, ['PENDING', 'SUCCESS', 'FAILED', 'EXPIRED']), expiresAt: instant(item.expiresAt), qrUrl,
      ...(receiver ? { receiverSnapshot: { accountName: text(receiver.accountName), bankCode: text(receiver.bankCode, 32), accountNumber: text(receiver.accountNumber, 64) } } : {}), receipts: Object.freeze(receipts) });
  });
  if (history.length > Number(r.total) || new Set(history.map(item => item.id)).size !== history.length || new Set(topUps.map(item => item.id)).size !== topUps.length) invalid();
  let topUpLimits: WalletReply['topUpLimits'];
  if (r.topUpLimits != null) {
    const limits = row(r.topUpLimits);
    topUpLimits = Object.freeze({ minimum: amount(limits.minimum), maximum: amount(limits.maximum) });
    if (BigInt(topUpLimits.minimum) < 1n || BigInt(topUpLimits.minimum) > BigInt(topUpLimits.maximum)) invalid();
  }
  const available = flag(r.topUpAvailable);
  if (available && !topUpLimits) invalid();
  return Object.freeze({ internalTest: false, simulation: flag(r.simulation), topUpProvider: choice(r.topUpProvider??(wallet.scope==='DEMO'?'MOCK':'SEPAY_LIVE'),['MOCK','SEPAY_LIVE','SEPAY_TEST']) as 'MOCK'|'SEPAY_LIVE'|'SEPAY_TEST', topUpAvailable: available, topUpLimits,
    wallet: Object.freeze({ scope: wallet.scope as 'LIVE_LAB'|'DEMO', availableVnd: amount(wallet.availableVnd), heldVnd: amount(wallet.heldVnd) }),
    history: Object.freeze(history), topUps: Object.freeze(topUps), total: Number(r.total) });
}
