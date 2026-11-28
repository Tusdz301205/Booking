import {isTestPaymentCode} from './test-payment-code.js';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { sepayConfiguration, type SePayConfiguration } from './sepay-webhook.validation.js';

// Persisted historical identifiers are unchanged: the database receipt/ledger
// guards bind these values together. They no longer imply an account allowlist.
export const LIVE_WALLET_SCOPE = 'LIVE_LAB' as const;
export type WalletScope = 'DEMO' | typeof LIVE_WALLET_SCOPE;
// This application only supports simulated payments, regardless of stale environment flags.
export const simulatedPayments = () => true;
export const activeWalletScope = ():WalletScope => 'DEMO';
export function testWalletConfiguration(receiveOnly=false):SePayConfiguration & {accountName:string} {
  if(!receiveOnly&&process.env.SEPAY_TEST_WALLET_ENABLED!=='true')throw new ServiceUnavailableException('SePay test wallet is disabled');
  const config=sepayConfiguration({SEPAY_WEBHOOK_ENABLED:'true',SEPAY_ENVIRONMENT:'test',SEPAY_WEBHOOK_SECRET:process.env.SEPAY_TEST_WALLET_WEBHOOK_SECRET,SEPAY_WEBHOOK_BANK_GATEWAY:process.env.SEPAY_TEST_WALLET_BANK_CODE,SEPAY_WEBHOOK_ACCOUNT_NUMBER:process.env.SEPAY_TEST_WALLET_ACCOUNT_NUMBER});
  const accountName=process.env.SEPAY_TEST_WALLET_ACCOUNT_NAME?.trim()??'';
  if(!accountName||accountName.length>120||/[\u0000-\u001f]/.test(accountName))throw new ServiceUnavailableException('Test wallet account holder is missing');
  walletLimits();return {...config,accountName};
}
export function testWalletAvailable(){try{testWalletConfiguration();return true;}catch{return false;}}
export type TestReceiverSnapshot={bankCode:string;accountNumber:string;accountName:string;environment:'test'};
export const testReceiverSnapshot=(config:ReturnType<typeof testWalletConfiguration>):TestReceiverSnapshot=>({bankCode:config.gateway,accountNumber:config.accountNumber,accountName:config.accountName,environment:'test'});

export function qrForTestInvoice(invoice:{provider:string;status:string;expiresAt:Date;code:string;amountVnd:bigint;receiverSnapshot:unknown}) {
  if(invoice.provider!=='SEPAY_TEST'||invoice.status!=='PENDING'||+invoice.expiresAt<=Date.now()||!isTestPaymentCode(invoice.code))return null;
  let config:ReturnType<typeof testWalletConfiguration>;
  try{config=testWalletConfiguration();}catch{return null;}
  const snapshot=invoice.receiverSnapshot as TestReceiverSnapshot|null;
  if(!snapshot||snapshot.environment!=='test'||snapshot.bankCode.toLowerCase()!==config.gateway.toLowerCase()||snapshot.accountNumber!==config.accountNumber)return null;
  const query=new URLSearchParams({bank:snapshot.bankCode,acc:snapshot.accountNumber,amount:invoice.amountVnd.toString(),des:invoice.code,holder:snapshot.accountName,template:'compact',showinfo:'true'});
  return 'https://vietqr.app/img?'+query;
}

export function walletScope(value: unknown): WalletScope | undefined {
  if (value === undefined) return undefined;
  if (value !== 'DEMO' && value !== LIVE_WALLET_SCOPE) throw new BadRequestException('Invalid wallet scope');
  return value;
}

function limit(name: string, fallback: number) {
  const text = process.env['SEPAY_TEST_WALLET_' + name] ?? String(fallback);
  if (!/^[1-9][0-9]*$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) > 1_000_000_000) {
    throw new ServiceUnavailableException('Invalid wallet top-up limits');
  }
  return BigInt(text);
}

export function walletLimits() {
  const minimum = limit('MIN_TOPUP_VND', 1000), maximum = limit('MAX_TOPUP_VND', 500000);
  if (minimum > maximum) throw new ServiceUnavailableException('Invalid wallet top-up limits');
  return { minimum, maximum };
}
