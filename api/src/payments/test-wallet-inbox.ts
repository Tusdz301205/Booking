import {testPaymentCodes} from './test-payment-code.js';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { mutationTransaction } from '../common/mutation-authority.js';
import { parseSePayTransaction, verifySePaySignature } from './sepay-webhook.validation.js';
import { testWalletConfiguration, type TestReceiverSnapshot } from './wallet-policy.js';
import { lockWallet } from './wallet-core.js';
import { completeTopUp } from './wallet-topup-core.js';
import type { IncomingHttpHeaders } from 'node:http';

export async function processTestWalletReceipt(tx: Prisma.TransactionClient, id: string) {
  const event = await tx.sePayWebhookEvent.findUniqueOrThrow({where:{id}});
  if (event.channel !== 'WALLET_TEST' || event.connectionId || event.environment !== 'test') return false;
  if (event.processing === 'TOPUP_APPLIED') return true;
  const review = async (reason:string, topUpId?:string) => {
    const changed=await tx.sePayWebhookEvent.updateMany({where:{id,processing:{not:'TOPUP_APPLIED'},OR:[{processing:{not:'MANUAL_REVIEW'}},{reviewReason:null},{reviewReason:{not:reason}}]},data:{processing:'MANUAL_REVIEW',reviewReason:reason,reviewedAt:new Date(),...(topUpId?{topUpId}:{})}});
    if(changed.count)await tx.auditLog.create({data:{action:'TEST_WALLET_RECEIPT_REVIEW',entityType:'SePayWebhookEvent',entityId:id,metadata:{reason,performedBy:'SYSTEM'}}});
    return false;
  };
  let config:ReturnType<typeof testWalletConfiguration>;
  try { config=testWalletConfiguration(true); } catch { return review('WALLET_NOT_CONFIGURED'); }
  if(event.transferType!=='in')return review('OUTGOING_TRANSFER');
  if(event.gateway.toLowerCase()!==config.gateway.toLowerCase()||event.accountNumber!==config.accountNumber||event.subAccount)return review('RECEIVING_ACCOUNT_MISMATCH');
  const codes=testPaymentCodes(event.content+' '+(event.paymentCode??''));
  if(codes.length!==1)return review('MISSING_OR_AMBIGUOUS_CODE');
  const invoice=await tx.walletTopUp.findUnique({where:{code:codes[0]},include:{wallet:{include:{customer:{select:{userId:true,deletedAt:true}}}}}});
  if(!invoice||invoice.provider!=='SEPAY_TEST'||invoice.wallet.scope!=='DEMO')return review('INVOICE_NOT_FOUND');
  const userId=invoice.wallet.customer.userId;
  // Identity -> customer -> wallet -> invoice -> receipt: same order as create/booking.
  await tx.$queryRaw`SELECT id FROM users WHERE id=${userId}::uuid FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT g.id FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=${userId}::uuid AND r.code='CUSTOMER' AND g.business_id IS NULL AND g.branch_id IS NULL ORDER BY g.id FOR SHARE OF g`;
  await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${invoice.wallet.customerId}::uuid FOR UPDATE`;
  await lockWallet(tx,invoice.wallet.customerId,'DEMO');
  await tx.$queryRaw`SELECT id FROM wallet_topups WHERE id=${invoice.id}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM sepay_webhook_events WHERE id=${id}::uuid FOR UPDATE`;
  const current=await tx.walletTopUp.findUniqueOrThrow({where:{id:invoice.id}}),receipt=await tx.sePayWebhookEvent.findUniqueOrThrow({where:{id}});
  if(receipt.processing==='TOPUP_APPLIED')return true;
  const snapshot=current.receiverSnapshot as TestReceiverSnapshot|null;
  if(!await tx.customerProfile.findFirst({where:{id:invoice.wallet.customerId,deletedAt:null}})||!await tx.user.findFirst({where:{id:userId,isActive:true,deletedAt:null}})||!await tx.userRole.findFirst({where:{userId,role:{code:'CUSTOMER'},businessId:null,branchId:null,OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}}))return review('CUSTOMER_NOT_AUTHORIZED',invoice.id);
  try{config=testWalletConfiguration(true);}catch{return review('WALLET_NOT_CONFIGURED',invoice.id);}
  if(event.accountNumber!==config.accountNumber||event.gateway.toLowerCase()!==config.gateway.toLowerCase())return review('RECEIVING_ACCOUNT_MISMATCH',invoice.id);
  if(!snapshot||snapshot.environment!=='test'||snapshot.bankCode.toLowerCase()!==event.gateway.toLowerCase()||snapshot.accountNumber!==event.accountNumber)return review('INVOICE_RECEIVER_MISMATCH',invoice.id);
  if(current.amountVnd!==event.amountVnd)return review(event.amountVnd<current.amountVnd?'UNDERPAID':'OVERPAID',invoice.id);
  if(current.status==='SUCCESS')return review('ADDITIONAL_BANK_PAYMENT',invoice.id);
  if(current.status!=='PENDING'||+current.expiresAt<=Date.now()||+event.transactionAt>+current.expiresAt)return review('INVOICE_EXPIRED_OR_CLOSED',invoice.id);
  if(+event.transactionAt<+current.createdAt-60000||+event.transactionAt>Date.now()+300000)return review('BANK_TRANSACTION_TIME_MISMATCH',invoice.id);
  const identity=['sepay','test',event.gateway.toLowerCase(),event.accountNumber,event.providerTransactionId.toString()].join(':');
  const posted=await completeTopUp(tx,invoice.id,{provider:'SEPAY_TEST',code:current.code,amount:current.amountVnd,identity,success:true,bankEventId:id});
  if(!posted)return review('POSTING_NOT_APPLIED',invoice.id);
  await tx.sePayWebhookEvent.update({where:{id},data:{processing:'TOPUP_APPLIED',topUpId:invoice.id,reviewReason:null,reviewedAt:new Date()}});
  return true;
}

export async function receiveTestWalletReceipt(client:PrismaClient,raw:Buffer|undefined,headers:IncomingHttpHeaders){
  const config=testWalletConfiguration(true);
  const event=parseSePayTransaction(verifySePaySignature(raw,headers,config),config,{allowReceiverMismatch:true});
  let stored;
  try{
    await client.sePayWebhookEvent.createMany({data:[{...event,channel:'WALLET_TEST',processing:'RETRY_PENDING'}],skipDuplicates:true});
    stored=await client.sePayWebhookEvent.findFirst({where:{connectionId:null,environment:'test',providerTransactionId:event.providerTransactionId}});
  }catch{throw new ServiceUnavailableException('Test receipt storage is unavailable');}
  if(!stored)throw new ServiceUnavailableException('Test receipt was not persisted');
  if(stored.fingerprint!==event.fingerprint)throw new ConflictException('Bank receipt identity conflicts');
  if(stored.channel!=='WALLET_TEST')throw new ConflictException('Receipt belongs to a different payment inbox');
  await mutationTransaction(client,tx=>processTestWalletReceipt(tx,stored.id),8);
  return {success:true as const};
}

export async function recoverTestWalletInbox(client:PrismaClient,limit:number){
  try{testWalletConfiguration(true);}catch{return 0;}
  const pending=await client.sePayWebhookEvent.findMany({where:{channel:'WALLET_TEST',processing:'RETRY_PENDING'},orderBy:[{receivedAt:'asc'},{id:'asc'}],take:limit,select:{id:true}});
  let failed=0;for(const row of pending){try{await mutationTransaction(client,tx=>processTestWalletReceipt(tx,row.id),8);}catch{failed++;}}
  return failed;
}
