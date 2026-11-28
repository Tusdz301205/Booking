import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import {RequirePermission} from '../common/permissions.js';
import {Actor} from '../common/tenant-scope.js';
import {WalletService} from './wallet.service.js';
import {walletScope} from './wallet-policy.js';
import {BusinessWithdrawalService} from './business-withdrawal.service.js';
import {MockPayoutProvider} from './mock-payout.provider.js';
const pageNumber=(value:unknown)=>{const n=value===undefined?1:Number(value);if(!Number.isSafeInteger(n)||n<1||n>100000)throw new BadRequestException('Invalid page');return n;};
@Controller('wallet')
@RequirePermission('account.self')
export class WalletController {
 constructor(private readonly service:WalletService,private readonly withdrawals:BusinessWithdrawalService){}
 @Get('businesses/:businessId/withdrawals') withdrawalsList(@Req() r:{actor:Actor},@Param('businessId',ParseUUIDPipe) id:string,@Query('scope') scope?:string,@Query('page') page?:string){return this.withdrawals.list(r.actor,id,walletScope(scope),pageNumber(page));}
 @Post('businesses/:businessId/withdrawals') @HttpCode(200) requestWithdrawal(@Req() r:{actor:Actor},@Param('businessId',ParseUUIDPipe) id:string,@Headers('idempotency-key') key:unknown,@Body() body:Record<string,unknown>){return this.withdrawals.request(r.actor,id,key,body);}
 @Post('businesses/:businessId/withdrawals/:id/cancel') @HttpCode(200) cancelWithdrawal(@Req() r:{actor:Actor},@Param('businessId',ParseUUIDPipe) business:string,@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,unknown>){return this.withdrawals.review(r.actor,id,'cancel',body,business);}
 @Post('admin/withdrawals/:id/:action') @HttpCode(200) decideWithdrawal(@Req() r:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Param('action') action:string,@Body() body:Record<string,unknown>){if(!['approve','reject','retry','cancel'].includes(action))throw new BadRequestException('Invalid decision');return this.withdrawals.review(r.actor,id,action as 'approve'|'reject'|'retry'|'cancel',body);}
 @Get() mine(@Req() r:{actor:Actor},@Query('page') page?:string,@Query('scope') scope?:string){return this.service.mine(r.actor,pageNumber(page),walletScope(scope));}
 @Get('topups/:id') topUpStatus(@Req() r:{actor:Actor},@Param('id',ParseUUIDPipe) id:string){return this.service.topUpStatus(r.actor,id);}
 @Post('topups') @HttpCode(200) topUp(@Req() r:{actor:Actor},@Headers('idempotency-key') key:unknown,@Body() body:Record<string,unknown>){return this.service.topUp(r.actor,key,body);}
 @Get('businesses/:businessId') business(@Req() r:{actor:Actor},@Param('businessId',ParseUUIDPipe) id:string,@Query('scope') scope?:string){return this.service.businessSummary(r.actor,id,walletScope(scope));}
 @Post('businesses/:businessId/accounts') bank(@Req() r:{actor:Actor},@Param('businessId',ParseUUIDPipe) id:string,@Body() body:Record<string,unknown>){return this.service.addBank(r.actor,id,body);}
 @Put('businesses/:businessId/accounts/:id') updateBank(@Req() r:{actor:Actor},@Param('businessId',ParseUUIDPipe) business:string,@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,unknown>){return this.service.replaceBank(r.actor,business,id,body);}
 @Get('admin') admin(@Req() r:{actor:Actor},@Query('page') page?:string){return this.service.adminOverview(r.actor,pageNumber(page));}
 @Post('admin/businesses/:businessId/accounts/:id/verify') verify(@Req() r:{actor:Actor},@Param('businessId',ParseUUIDPipe) business:string,@Param('id',ParseUUIDPipe) id:string,@Body() body:{version?:unknown}){if(!Number.isSafeInteger(body?.version)||Number(body.version)<0)throw new BadRequestException('Current version required');return this.service.verifyBank(r.actor,business,id,Number(body.version));}
 @Post('admin/settlements') @HttpCode(200) settlement(@Req() r:{actor:Actor},@Headers('idempotency-key') key:unknown,@Body() body:Record<string,unknown>){return this.service.createSettlement(r.actor,key,body);}
 @Post('admin/settlements/:id/complete') @HttpCode(200) complete(@Req() r:{actor:Actor},@Param('id',ParseUUIDPipe) id:string){return this.service.completeSettlement(r.actor,id);}
 @Post('admin/receipts/:id/reconcile') @HttpCode(200) reconcile(@Req() r:{actor:Actor},@Param('id',ParseUUIDPipe) id:string){return this.service.reconcileReceipt(r.actor,id);}
}
@Module({controllers:[WalletController],providers:[WalletService,BusinessWithdrawalService,MockPayoutProvider]})
export class WalletModule {}
