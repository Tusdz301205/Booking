import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';

// Coarse process-level safety net, in addition to existing endpoint throttlers.
// Account login budgets are separately persisted/atomic across API processes.
@Injectable()
export class ApiBudgetGuard implements CanActivate {
  private readonly buckets = new Map<string, { count: number; until: number }>();
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<{ method:string; originalUrl?:string; ip?:string; socket?:{remoteAddress?:string}; actor?:{userId:string} }>();
    if (req.method === 'GET' && req.originalUrl?.split('?')[0] === '/api/v1/health') return true;
    const response = context.switchToHttp().getResponse<{setHeader(k:string,v:string):void}>();
    const now = Date.now(), key = req.actor ? 'user:' + req.actor.userId : 'ip:' + (req.ip ?? req.socket?.remoteAddress ?? 'unknown');
    let row = this.buckets.get(key);
    if (!row || row.until <= now) {
      if (this.buckets.size >= 20000) {
        for (const [id, value] of this.buckets) if (value.until <= now) this.buckets.delete(id);
        if (this.buckets.size >= 20000 && !row) { response.setHeader('Retry-After','60'); throw new HttpException('Request budget exhausted',429); }
      }
      row = { count: 0, until: now + 60000 }; this.buckets.set(key,row);
    }
    row.count++;
    if (row.count > (req.actor ? 300 : 600)) {
      response.setHeader('Retry-After',String(Math.max(1,Math.ceil((row.until-now)/1000))));
      throw new HttpException('Request budget exhausted',429);
    }
    return true;
  }
}
