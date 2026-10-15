import 'dotenv/config';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
});

const adapter = new PrismaPg(pool);

@Injectable()
export class PrismaService
    extends PrismaClient
    implements OnModuleInit, OnModuleDestroy {
    constructor() {
        super({ adapter, omit: {
            // These were previously stored in an unselected child relation.
            // Keep merged guest details out of default booking/API queries.
            booking: {
                guestContactId: true,
                guestContactFullName: true,
                guestContactPhone: true,
                guestContactEmail: true,
                guestContactCreatedAt: true,
            },
            customerProfile: {
                marketingId: true, marketingEmail: true, marketingSms: true,
                marketingPush: true, marketingPersonalizedPromotions: true,
                marketingCreatedAt: true, marketingUpdatedAt: true,
            },
            business: {
                cancellationPolicyId: true, cancellationPolicyFreeCancelHours: true,
                cancellationPolicyLateCancelFeePercent: true, cancellationPolicyNoShowFeePercent: true,
                cancellationPolicyRescheduleAllowedHours: true, cancellationPolicyNotes: true,
                cancellationPolicyUpdatedBy: true, cancellationPolicyCreatedAt: true,
                cancellationPolicyUpdatedAt: true,
            },
        } });
    }

    async onModuleInit() {
        await this.$connect();
    }

    async onModuleDestroy() {
        await this.$disconnect();
        await pool.end();
    }
}
