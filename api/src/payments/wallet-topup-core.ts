import {NotFoundException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client.js';
import {lockWallet,postWalletTransfer} from './wallet-core.js';
import type {WalletScope} from './wallet-policy.js';
export async function completeTopUp(tx:Prisma.TransactionClient,id:string,proof:{provider:string;code:string;amount:bigint;identity:string;success:boolean;bankEventId?:string},actorId?:string){
  const ref=await tx.walletTopUp.findUnique({where:{id},include:{wallet:true}});if(!ref)throw new NotFoundException('Top-up not found');
  // Historical providers remain readable, but only Test Mode can credit a wallet.
  const test=ref.provider==='SEPAY_TEST'&&ref.wallet.scope==='DEMO'&&proof.provider==='SEPAY_TEST';
  if(!test)return false;
  if(proof.success&&!proof.bankEventId)return false;
  // Same customer -> wallet -> invoice order on every top-up path.
  await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${ref.wallet.customerId}::uuid FOR UPDATE`;
  await lockWallet(tx,ref.wallet.customerId,ref.wallet.scope as WalletScope);await tx.$queryRaw`SELECT id FROM wallet_topups WHERE id=${id}::uuid FOR UPDATE`;
  const row=await tx.walletTopUp.findUniqueOrThrow({where:{id}});
  if(row.provider!==proof.provider||row.code!==proof.code||row.amountVnd!==proof.amount)return false;
  if(row.status!=='PENDING')return row.status==='SUCCESS'&&row.receiptIdentity===proof.identity;
  const now=new Date();if(+row.expiresAt<=+now){await tx.walletTopUp.update({where:{id},data:{status:'EXPIRED'}});return false;}
  if(!proof.success){await tx.walletTopUp.update({where:{id},data:{status:'FAILED',completedAt:now,receiptIdentity:proof.identity}});return false;}
  await postWalletTransfer(tx,{operationKey:'topup:'+id,kind:'TOPUP',walletId:row.walletId,amount:row.amountVnd,availableDelta:row.amountVnd,actorId,reason:'SEPAY_TEST_TOPUP'});
  await tx.walletTopUp.update({where:{id},data:{status:'SUCCESS',completedAt:now,receiptIdentity:proof.identity,bankEventId:proof.bankEventId}});
  await tx.auditLog.create({data:{actorId,action:'SEPAY_TEST_WALLET_TOPUP',entityType:'WalletTopUp',entityId:id,metadata:{amountVnd:row.amountVnd.toString(),simulation:true,provider:proof.provider}}});return true;
}
