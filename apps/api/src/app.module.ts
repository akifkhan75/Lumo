import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { CryptoModule } from './crypto/crypto.module';
import { RegionsModule } from './regions/regions.module';
import { LocationModule } from './location/location.module';
import { NotificationsModule } from './notifications/notifications.module';
import { IncidentsModule } from './incidents/incidents.module';
import { EvidenceModule } from './evidence/evidence.module';
import { EntitlementsModule } from './entitlements/entitlements.module';
import { OperatorsModule } from './operators/operators.module';
import { SafetyPlacesModule } from './safety-places/safety-places.module';
import { ProfileModule } from './profile/profile.module';
import { FlagsModule } from './flags/flags.module';
import { SessionsModule } from './sessions/sessions.module';
import { SettingsModule } from './settings/settings.module';
import { HazardReportsModule } from './hazard-reports/hazard-reports.module';
import { AuthModule } from './auth/auth.module';
import { AiModule } from './ai/ai.module';

@Module({
  imports: [
    // KI-22: the API had no rate limiting at all. Login was free to brute
    // force and the AI endpoints were free to run up a bill.
    //
    // These ceilings are deliberately generous because nothing on the
    // emergency path may ever be throttled. When the escalation endpoints
    // land in Phase 1 they are exempted explicitly with @SkipThrottle, not by
    // keeping the limit loose enough to miss them.
    ThrottlerModule.forRoot([
      { name: 'short', ttl: 1_000, limit: 10 },
      { name: 'long', ttl: 60_000, limit: 120 },
    ]),
    PrismaModule,
    CryptoModule,
    RegionsModule,
    LocationModule,
    NotificationsModule,
    IncidentsModule,
    EvidenceModule,
    EntitlementsModule,
    OperatorsModule,
    SafetyPlacesModule,
    ProfileModule,
    FlagsModule,
    SessionsModule,
    SettingsModule,
    HazardReportsModule,
    AuthModule,
    AiModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
