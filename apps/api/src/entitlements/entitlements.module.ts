import { Global, Module } from '@nestjs/common';
import { BILLING_PROVIDER, NoBillingProvider } from './billing-provider';
import { EntitlementsController } from './entitlements.controller';
import { EntitlementsService } from './entitlements.service';

/** Global so any service can ask "may this person?" without importing the module. Today the only provider is NoBillingProvider. */
@Global()
@Module({
  controllers: [EntitlementsController],
  providers: [EntitlementsService, { provide: BILLING_PROVIDER, useClass: NoBillingProvider }],
  exports: [EntitlementsService],
})
export class EntitlementsModule {}
