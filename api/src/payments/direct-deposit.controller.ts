import { Body, Controller, Get, Header, HttpCode, Module, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { RequirePermission } from '../common/permissions.js';
import type { Actor } from '../common/tenant-scope.js';
import { DirectDepositService } from './direct-deposit.service.js';
@Controller('payments')
export class DirectDepositController {
  constructor(private readonly service:DirectDepositService){}
  @Get('bookings/:id/deposit') @RequirePermission('account.self') @Header('Cache-Control','no-store')
  read(@Req() r:{actor:Actor},@Param('id',ParseUUIDPipe) id:string){return this.service.read(r.actor,id);}
  @Post('bookings/:id/deposit/:action') @RequirePermission('account.self') @HttpCode(200) @Header('Cache-Control','no-store')
  action(@Req() r:{actor:Actor},@Param('id',ParseUUIDPipe) id:string,@Param('action') action:string,@Body() body:Record<string,unknown>){return this.service.action(r.actor,id,action,body);}
}
@Module({controllers:[DirectDepositController],providers:[DirectDepositService]})
export class DirectDepositModule {}
