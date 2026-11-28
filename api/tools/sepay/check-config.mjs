import { testWalletConfiguration, walletLimits } from '../../dist/payments/wallet-policy.js';
import { PrismaService } from '../../dist/prisma/prisma.service.js';
const prisma = new PrismaService();
try {
  const receiver = testWalletConfiguration(), limits = walletLimits();
  for (const model of ['wallet', 'walletTopUp', 'walletTransfer', 'sePayWebhookEvent', 'businessPayable', 'businessWithdrawal']) await prisma.client[model].count();
  await prisma.client.wallet.findFirst({select:{scope:true,availableVnd:true,heldVnd:true,version:true}});
  await prisma.client.walletTopUp.findFirst({select:{bankEventId:true,receiverSnapshot:true}});
  await prisma.client.walletTransfer.findFirst({select:{availableAfterVnd:true,heldAfterVnd:true,walletVersion:true}});
  await prisma.client.sePayWebhookEvent.findFirst({select:{channel:true,processing:true,topUpId:true}});
  const guards=await prisma.client.$queryRaw`SELECT t.tgname::text AS name FROM pg_trigger t
    JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND t.tgenabled='O' AND t.tgname IN
    ('private_wallet_scope_immutable','private_topup_scope','private_transfer_scope',
     'test_wallet_invoice_receipt','test_wallet_receipt_invoice')`;
  if(guards.length!==5)throw Error('Required wallet/receipt database guards are missing');
  console.log(JSON.stringify({ configured: true, topUpsEnabled: process.env.SEPAY_TEST_WALLET_ENABLED === 'true',
    webhookPath: '/api/v1/payments/sepay/wallet/test/webhook', environment: 'test',
    authenticatedCustomers: 'all', bank: receiver.gateway, receivingAccount: '****' + receiver.accountNumber.slice(-4),
    minimum: limits.minimum.toString(), maximum: limits.maximum.toString(),
    simulatedBookingDeposits: true, bankPayoutsEnabled: false,
    schemaReady:true,receiptGuardsReady:true,externalConnectionsTested: false, transactionCreated: false }, null, 2));
} catch {
  console.error('Wallet configuration is not ready. Check SEPAY_TEST_WALLET_*, database migrations, and the API build. No transaction was created.');
  process.exitCode = 1;
} finally { await prisma.onModuleDestroy(); }
