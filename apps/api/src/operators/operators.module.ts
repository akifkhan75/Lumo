import { Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getOperatorJwtSecret } from '../config/env';
import { AdminHazardReviewController } from './admin-hazard-review.controller';
import { OperatorAuthGuard } from './operator-auth.guard';
import { OperatorAuthService } from './operator-auth.service';
import { OperatorsController } from './operators.controller';
import { OPERATOR_AUDIENCE, OPERATOR_JWT, OPERATOR_TOKEN_TTL } from './operators.tokens';

/**
 * The operator console's server side (PLAT-13, docs/specs/OPERATOR_CONSOLE.md). The operator JwtService is its OWN instance with a key derived from (but different to) the user key, so the two token
 * worlds cannot cross: a user token fails here, an operator token fails the user strategy.
 */
@Module({
  controllers: [OperatorsController, AdminHazardReviewController],
  providers: [
    OperatorAuthService,
    OperatorAuthGuard,
    {
      provide: OPERATOR_JWT,
      useFactory: () => new JwtService({ secret: getOperatorJwtSecret(), signOptions: { expiresIn: OPERATOR_TOKEN_TTL, audience: OPERATOR_AUDIENCE, issuer: 'lumo' }, verifyOptions: { audience: OPERATOR_AUDIENCE, issuer: 'lumo' } }),
    },
  ],
  exports: [OperatorAuthService],
})
export class OperatorsModule {}
