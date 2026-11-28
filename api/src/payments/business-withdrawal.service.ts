import {activeWalletScope} from './wallet-policy.js';
import {BadRequestException,ConflictException,Injectable,Logger,NotFoundException,OnModuleDestroy,OnModuleInit} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client.js';
import {PrismaService} from '../prisma/prisma.service.js';
import {Actor} from '../common/tenant-scope.js';
import {lockMutationAuthority,requireMutationAuthority,mutationTransaction} from '../common/mutation-authority.js';
import {hashFinancial,postWalletTransfer} from './wallet-core.js';
import {paymentText} from './wallet-validation.js';
import {walletScope,type WalletScope} from './wallet-policy.js';
import {MockPayoutProvider} from './mock-payout.provider.js';

const safe=(v:unknown)=>JSON.parse(JSON.stringify(v,(_k,x)=>typeof x==='bigint'?x.toString():x));
const uuid=(v:unknown)=>paymentText(v,36,/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
const key=(v:unknown)=>paymentText(v,128,/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/);
const version=(v:unknown)=>{if(!Number.isSafeInteger(v)||Number(v)<0)throw new BadRequestException('Current request version required');return Number(v);};
const include={events:{orderBy:[{createdAt:'asc'},{id:'asc'}],take:200,include:{actor:{select:{fullName:true}}}},attempts:{orderBy:{sequence:'asc'},take:100}} satisfies Prisma.BusinessWithdrawalInclude;

// Derived balances prevent drift and retain traceability down to a fraction of each deposit.
export async function withdrawalBalances(tx:Prisma.TransactionClient,businessId:string,scope:WalletScope){
 const rows=await tx.$queryRaw<{available:bigint;locked:bigint;completed:bigint}[]>`
 SELECT
  COALESCE((SELECT sum(p.amount_vnd) FROM business_payables p JOIN booking_deposits d ON d.id=p.deposit_id JOIN wallets w ON w.id=d.wallet_id
   WHERE p.business_id=${businessId}::uuid AND p.settlement_id IS NULL AND w.scope=${scope}),0)::bigint
   -COALESCE((SELECT sum(a.amount_vnd) FROM withdrawal_allocations a JOIN business_withdrawals r ON r.id=a.withdrawal_id
     WHERE r.business_id=${businessId}::uuid AND r.wallet_scope=${scope} AND NOT a.released),0)::bigint AS available,
  COALESCE((SELECT sum(amount_vnd) FROM business_withdrawals WHERE business_id=${businessId}::uuid AND wallet_scope=${scope}
     AND status IN ('PENDING_APPROVAL','PROCESSING','FAILED')),0)::bigint
   +COALESCE((SELECT sum(amount_vnd) FROM sim_settlements WHERE business_id=${businessId}::uuid AND wallet_scope=${scope} AND status='PENDING'),0)::bigint AS locked,
  COALESCE((SELECT sum(amount_vnd) FROM business_withdrawals WHERE business_id=${businessId}::uuid AND wallet_scope=${scope}
     AND status='SIMULATED_COMPLETED'),0)::bigint
   +COALESCE((SELECT sum(amount_vnd) FROM sim_settlements WHERE business_id=${businessId}::uuid AND wallet_scope=${scope} AND status='SIMULATED_PAID'),0)::bigint AS completed`;
 return rows[0];
}

@Injectable()
export class BusinessWithdrawalService implements OnModuleInit,OnModuleDestroy {
 private readonly logger=new Logger(BusinessWithdrawalService.name);
 private timer?:ReturnType<typeof setInterval>;
 private running?:Promise<void>;
 private stopping=false;
 constructor(private readonly prisma:PrismaService,private readonly provider:MockPayoutProvider){prisma.beforeDisconnect(()=>this.onModuleDestroy());}
 onModuleInit(){if(process.env.NODE_ENV==='test')return;this.timer=setInterval(()=>{if(!this.running&&!this.stopping){this.running=this.recover().catch(()=>{this.logger.warn('Withdrawal recovery deferred');}).finally(()=>{this.running=undefined;});}},60000);this.timer.unref();}
 async onModuleDestroy(){this.stopping=true;if(this.timer)clearInterval(this.timer);this.timer=undefined;await this.running;}
 private transaction<T>(work:(tx:Prisma.TransactionClient)=>Promise<T>){return mutationTransaction(this.prisma.client,work,8);}
 private async business(tx:Prisma.TransactionClient,actor:Actor,id:string,admin=false){
  await lockMutationAuthority(tx,actor,admin?'PLATFORM_ADMIN':'BUSINESS_OWNER',admin?null:id);
  await tx.$queryRaw`SELECT id FROM businesses WHERE id=${id}::uuid FOR UPDATE`;
  await requireMutationAuthority(tx,actor,admin?'PLATFORM_ADMIN':'BUSINESS_OWNER',admin?null:id);
  if(!await tx.business.findFirst({where:{id,deletedAt:null,...(admin?{}:{status:'APPROVED',owner:{userId:actor.userId,deletedAt:null}})}}))throw new NotFoundException('Business not found');
 }
 private async event(tx:Prisma.TransactionClient,id:string,businessId:string,fromStatus:string|null,toStatus:string,reason:string,actorId?:string){
  await tx.withdrawalEvent.create({data:{withdrawalId:id,fromStatus,toStatus,reason,actorId}});
  await tx.auditLog.create({data:{actorId,businessId,action:'WITHDRAWAL_'+toStatus,entityType:'BusinessWithdrawal',entityId:id,metadata:{fromStatus,reason,provider:'MOCK'}}});
  const business=await tx.business.findUniqueOrThrow({where:{id:businessId},select:{owner:{select:{userId:true}}}});
  await tx.notificationOutbox.create({data:{eventType:'BUSINESS_WITHDRAWAL_UPDATED',aggregateId:id,userId:business.owner.userId,
   dedupeKey:'withdrawal:'+id+':'+(await tx.withdrawalEvent.count({where:{withdrawalId:id}})),payload:{withdrawalId:id,businessId,status:toStatus}}});
 }
 async list(actor:Actor,businessId:string,scope:WalletScope=activeWalletScope(),page=1){return this.transaction(async tx=>{
  await this.business(tx,actor,businessId);
  const [balances,items,total]=await Promise.all([withdrawalBalances(tx,businessId,scope),tx.businessWithdrawal.findMany({where:{businessId,walletScope:scope},include,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(page-1)*20,take:20}),tx.businessWithdrawal.count({where:{businessId,walletScope:scope}})]);
  await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',businessId);return safe({simulation:true,walletScope:scope,balances,items,total,page,limit:20});
 });}
 async request(actor:Actor,businessId:string,requestKey:unknown,raw:Record<string,unknown>){
  if(!raw||Object.keys(raw).some(k=>!['amountVnd','accountId','walletScope'].includes(k)))throw new BadRequestException('Invalid withdrawal fields');
  const amount=BigInt(paymentText(raw.amountVnd,15,/^[1-9][0-9]*$/)),accountId=uuid(raw.accountId),scope=walletScope(raw.walletScope)??activeWalletScope();
  const operationKey='withdrawal-request:'+hashFinancial({actor:actor.userId,key:key(requestKey)}),fingerprint=hashFinancial({businessId,amount:amount.toString(),accountId,scope});
  return this.transaction(async tx=>{
   await this.business(tx,actor,businessId);const prior=await tx.businessWithdrawal.findUnique({where:{operationKey},include});
   if(prior){if(prior.fingerprint!==fingerprint)throw new ConflictException('Withdrawal key used with different terms');return safe(prior);}
   const account=await tx.businessBankAccount.findFirst({where:{id:accountId,businessId,status:'VERIFIED_DEMO'}});
   if(!account)throw new ConflictException('Select an approved business bank account');
   const balances=await withdrawalBalances(tx,businessId,scope);if(amount>balances.available)throw new ConflictException('Số dư có thể nhận không đủ.');
   const row=await tx.businessWithdrawal.create({data:{businessId,walletScope:scope,operationKey,fingerprint,amountVnd:amount,requestedBy:actor.userId,
    bankSnapshot:{accountId:account.id,bankCode:account.bankCode,bankName:account.bankName,accountNumber:account.accountNumber,accountName:account.accountName,verification:account.status}}});
   const items=await tx.$queryRaw<{id:string;remaining:bigint}[]>`SELECT p.id,(p.amount_vnd-COALESCE((SELECT sum(a.amount_vnd) FROM withdrawal_allocations a WHERE a.payable_id=p.id AND NOT a.released),0))::bigint AS remaining
    FROM business_payables p JOIN booking_deposits d ON d.id=p.deposit_id JOIN wallets w ON w.id=d.wallet_id
    WHERE p.business_id=${businessId}::uuid AND p.settlement_id IS NULL AND w.scope=${scope} ORDER BY p.created_at,p.id FOR UPDATE OF p`;
   let left=amount;for(const item of items){if(left===0n)break;if(item.remaining<=0n)continue;const take=left<item.remaining?left:item.remaining;
    await tx.withdrawalAllocation.create({data:{withdrawalId:row.id,payableId:item.id,amountVnd:take}});left-=take;}
   if(left!==0n)throw new ConflictException('Payable balance changed; retry');
   await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',businessId);await this.event(tx,row.id,businessId,null,row.status,'OWNER_REQUESTED',actor.userId);
   return safe(await tx.businessWithdrawal.findUniqueOrThrow({where:{id:row.id},include}));
  });
 }
 async review(actor:Actor,id:string,action:'approve'|'reject'|'retry'|'cancel',raw:Record<string,unknown>,ownerBusinessId?:string){
  if(!raw||Object.keys(raw).some(k=>!['version','reason'].includes(k)))throw new BadRequestException('Invalid decision fields');const expected=version(raw.version);
  const reason=action==='reject'||action==='cancel'?paymentText(raw.reason,500):(action==='retry'?'ADMIN_RETRY':'ADMIN_APPROVED');
  const decision=await this.transaction(async tx=>{
   const ref=await tx.businessWithdrawal.findUnique({where:{id}});if(!ref||ownerBusinessId&&ref.businessId!==ownerBusinessId)throw new NotFoundException('Withdrawal not found');
   await this.business(tx,actor,ref.businessId,!ownerBusinessId);
   await tx.$queryRaw`SELECT id FROM business_withdrawals WHERE id=${id}::uuid FOR UPDATE`;
   const row=await tx.businessWithdrawal.findUniqueOrThrow({where:{id}});
   if((action==='approve'||action==='retry')&&row.status==='SIMULATED_COMPLETED')return row;
   // A lost approval response can safely resume the already approved command.
   if(action==='approve'&&row.status==='PROCESSING')return row;
   if(row.version!==expected)throw new ConflictException('Yêu cầu đã thay đổi. Hãy tải lại.');
   const allowed=action==='approve'||action==='reject'?row.status==='PENDING_APPROVAL':action==='retry'?row.status==='FAILED':['PENDING_APPROVAL','FAILED'].includes(row.status);
   if(!allowed||ownerBusinessId&&action!=='cancel')throw new ConflictException('Invalid withdrawal state');
   if(action==='retry'&&await tx.withdrawalAttempt.count({where:{withdrawalId:id}})>=50)throw new ConflictException('Retry limit reached; cancel the request');
   const status=action==='reject'?'REJECTED':action==='cancel'?'CANCELLED':'PROCESSING';
   if(status==='REJECTED'||status==='CANCELLED')await tx.withdrawalAllocation.updateMany({where:{withdrawalId:id,released:false},data:{released:true}});
   const updated=await tx.businessWithdrawal.update({where:{id},data:{status,reason,version:{increment:1},...(!ownerBusinessId?{reviewedBy:actor.userId,reviewedAt:new Date()}:{})}});
   await requireMutationAuthority(tx,actor,ownerBusinessId?'BUSINESS_OWNER':'PLATFORM_ADMIN',ownerBusinessId??null);
   await this.event(tx,id,row.businessId,row.status,status,reason,actor.userId);return updated;
  });
  // Approval is durable before adapter execution. Recovery resumes PROCESSING after restart.
  if(decision.status==='PROCESSING')await this.process(id,actor);
  return this.readAuthorized(actor,id,ownerBusinessId);
 }
 private async readAuthorized(actor:Actor,id:string,ownerBusinessId?:string){return this.transaction(async tx=>{
  const row=await tx.businessWithdrawal.findUniqueOrThrow({where:{id},select:{businessId:true}});await this.business(tx,actor,row.businessId,!ownerBusinessId);
  return safe(await tx.businessWithdrawal.findUniqueOrThrow({where:{id},include}));
 });}
 async process(id:string,actor?:Actor){return this.transaction(async tx=>{
  const ref=await tx.businessWithdrawal.findUnique({where:{id}});if(!ref)return;
  if(actor)await this.business(tx,actor,ref.businessId,true);else await tx.$queryRaw`SELECT id FROM businesses WHERE id=${ref.businessId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM business_withdrawals WHERE id=${id}::uuid FOR UPDATE`;
  const row=await tx.businessWithdrawal.findUniqueOrThrow({where:{id}});if(row.status!=='PROCESSING')return;
  const sequence=await tx.withdrawalAttempt.count({where:{withdrawalId:id}})+1;
  let result;try{result=await this.provider.execute({id,amountVnd:row.amountVnd,bankSnapshot:row.bankSnapshot});}catch{result={success:false as const,errorCode:'MOCK_PROVIDER_ERROR'};}
  const success=result.success===true,status=success?'SIMULATED_COMPLETED':'FAILED';
  await tx.withdrawalAttempt.create({data:{withdrawalId:id,sequence,provider:'MOCK',status:success?'SUCCESS':'FAILED',...(result.success?{reference:result.reference}:{errorCode:result.errorCode})}});
  if(success)await postWalletTransfer(tx,{operationKey:'withdrawal:'+id,kind:'SETTLEMENT',businessId:row.businessId,amount:row.amountVnd,actorId:actor?.userId,reason:'MOCK_PAYOUT_COMPLETED'});
  await tx.businessWithdrawal.update({where:{id},data:{status,version:{increment:1},completedAt:success?new Date():null,reason:success?'MOCK_PAYOUT_COMPLETED':'MOCK_PAYOUT_FAILED'}});
  if(actor)await requireMutationAuthority(tx,actor,'PLATFORM_ADMIN',null);
  await this.event(tx,id,row.businessId,row.status,status,success?'MOCK_PAYOUT_COMPLETED':'MOCK_PAYOUT_FAILED',actor?.userId);
 });}
 async recover(){
  const rows=await this.prisma.client.businessWithdrawal.findMany({where:{status:'PROCESSING'},orderBy:[{updatedAt:'asc'},{id:'asc'}],take:20,select:{id:true}});
  for(const row of rows){if(this.stopping)break;try{await this.process(row.id);}catch{this.logger.warn('An approved withdrawal remains pending recovery');}}
 }
}
