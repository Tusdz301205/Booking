import { Controller, Get, Module, Param, ParseEnumPipe, Query, Req } from '@nestjs/common';
import { Actor } from '../common/tenant-scope.js';
import { RequirePermission } from '../common/permissions.js';
import { OwnerRankingQuery, OwnerReportQuery, RankingKind } from './dto/reports.dto.js';
import { ReportsService } from './reports.service.js';
import { AdminReportsService } from './admin-reports.service.js';
import { AdminBookingQuery, AdminCatalogQuery, AdminGroupKind, AdminOptionQuery } from './dto/admin-reports.dto.js';
@Controller('reports') @RequirePermission('account.self')
class ReportsController {
  constructor(private readonly reports: ReportsService, private readonly admin: AdminReportsService) {}
  @Get(['owner-dashboard', 'owner']) overview(@Req() req: { actor: Actor }, @Query() query: OwnerReportQuery) { return this.reports.overview(req.actor, query); }
  @Get('owner/top/:kind') top(@Req() req: { actor: Actor }, @Param('kind', new ParseEnumPipe(RankingKind)) kind: RankingKind, @Query() query: OwnerRankingQuery) { return this.reports.top(req.actor, query, kind); }
  @Get('admin-dashboard') @RequirePermission('reports.admin') adminOverview(@Req() req:{actor:Actor},@Query() q:AdminBookingQuery){return this.admin.overview(req.actor,q);}
  @Get('admin/bookings') @RequirePermission('reports.admin') adminBookings(@Req() req:{actor:Actor},@Query() q:AdminBookingQuery){return this.admin.bookings(req.actor,q);}
  @Get('admin/bookings-by-:kind') @RequirePermission('reports.admin') adminGroups(@Req() req:{actor:Actor},@Param('kind',new ParseEnumPipe(AdminGroupKind)) kind:AdminGroupKind,@Query() q:AdminBookingQuery){return this.admin.groups(req.actor,q,kind);}
  @Get('admin/category-businesses') @RequirePermission('reports.admin') catalog(@Req() req:{actor:Actor},@Query() q:AdminCatalogQuery){return this.admin.catalog(req.actor,q);}
  @Get('admin/category-businesses/list') @RequirePermission('reports.admin') catalogBusinesses(@Req() req:{actor:Actor},@Query() q:AdminCatalogQuery){return this.admin.catalogBusinesses(req.actor,q);}
  @Get('admin/options/:kind') @RequirePermission('reports.admin') options(@Req() req:{actor:Actor},@Param('kind',new ParseEnumPipe(AdminGroupKind)) kind:AdminGroupKind,@Query() q:AdminOptionQuery){return this.admin.options(req.actor,q,kind);}
}
@Controller('admin') @RequirePermission('reports.admin')
class AdminSummaryController {
  constructor(private readonly admin:AdminReportsService){}
  @Get('summary') summary(@Req() req:{actor:Actor},@Query() q:AdminBookingQuery){return this.admin.overview(req.actor,q);}
}
@Module({ controllers: [ReportsController,AdminSummaryController], providers: [ReportsService,AdminReportsService] })
export class ReportsModule {}
