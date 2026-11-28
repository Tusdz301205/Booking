import { WaitlistModule } from './waitlist/waitlist.controller.js';
import { AccountDeletionModule } from './customers/account-deletion.controller.js';
import {WalletModule} from './payments/wallet.controller.js';
import { Controller, Get, Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.service.js';
import { AuthModule } from './auth/auth.controller.js';
import { APP_GUARD } from '@nestjs/core';
import { RolesGuard } from './common/guards/roles.guard.js';
import { ApiBudgetGuard } from './common/guards/api-budget.guard.js';
import { Public } from './common/permissions.js';
import { BusinessesModule } from './businesses/businesses.controller.js';
import { BranchesModule } from './branches/branches.controller.js';
import { ApprovalsModule } from './admin/approvals.controller.js';
import { CategoriesModule } from './services/categories.controller.js';
import { ServicesModule } from './services/services.controller.js';
import { VariantsModule } from './services/variants.controller.js';
import { StaffModule } from './staff/staff.controller.js';
import { CombosModule } from './combos/combos.controller.js';
import { AccountsModule } from './admin/accounts.controller.js';
import { SavedServicesModule } from './customers/saved-services.controller.js';
import { ProfileModule } from './customers/profile.controller.js';
import { LocationsModule } from './locations/locations.controller.js';
import { BookingsModule } from './bookings/bookings.controller.js';
import { RecurringModule } from './recurring/recurring.controller.js';
import { PromotionsModule } from './promotions/promotions.controller.js';
import { ReviewsModule } from './reviews/reviews.controller.js';
import { ReviewAnalysisModule } from './reviews/review-analysis.controller.js';
import { MediaModule } from './media/media.controller.js';
import { DocumentsModule } from './documents/documents.controller.js';
import { NotificationsModule } from './notifications/notifications.controller.js';
import { ReportsModule } from './reports/reports.controller.js';
import { ChatModule } from './chat/chat.controller.js';
import { DirectDepositModule } from './payments/direct-deposit.controller.js';
import { SePayWebhookModule } from './payments/sepay-webhook.controller.js';

@Controller('health')
@Public()
class HealthController {
  @Get()
  health(): { status: string } {
    return { status: 'ok' };
  }
}

@Module({ imports: [WaitlistModule, AccountDeletionModule, WalletModule, PrismaModule, AuthModule, BusinessesModule, BranchesModule, ApprovalsModule, CategoriesModule, ServicesModule, VariantsModule, StaffModule, CombosModule, AccountsModule, SavedServicesModule, ProfileModule, LocationsModule, BookingsModule, RecurringModule, PromotionsModule, ReviewsModule, ReviewAnalysisModule, MediaModule, DocumentsModule, NotificationsModule, ReportsModule, ChatModule, SePayWebhookModule, DirectDepositModule], controllers: [HealthController], providers: [{ provide: APP_GUARD, useClass: RolesGuard }, { provide: APP_GUARD, useClass: ApiBudgetGuard }] })
export class AppModule {}
