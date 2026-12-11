import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { MIN_ROLE } from './min-role.decorator';
import { OperatorAuthService } from './operator-auth.service';
import { roleAtLeast, type OperatorRole } from './operator-roles';
import { OPERATOR_JWT } from './operators.tokens';

/**
 * Guards every /api/v1/admin route. Two independent reasons a request is refused:
 *  - 401: the bearer token is not a valid OPERATOR token. It is verified with the operator key (a different key from the user token's), so a user token fails here as a matter of cryptography, not a flag we could forget.
 *  - 403: the operator is real but their role is below what the route needs (@MinRole).
 * A disabled operator is 401 even mid-session, because `principalFor` re-reads the row every request.
 */
@Injectable()
export class OperatorAuthGuard implements CanActivate {
  constructor(
    @Inject(OPERATOR_JWT) private readonly jwt: JwtService,
    private readonly operators: OperatorAuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { operator?: unknown }>();
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new UnauthorizedException('Operator sign-in required.');

    let payload: { sub?: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Operator sign-in required.');
    }
    const principal = payload.sub ? await this.operators.principalFor(payload.sub) : null;
    if (!principal) throw new UnauthorizedException('Operator sign-in required.');

    const min = this.reflector.getAllAndOverride<OperatorRole | undefined>(MIN_ROLE, [context.getHandler(), context.getClass()]) ?? 'viewer';
    if (!roleAtLeast(principal.role, min)) throw new ForbiddenException(`This needs the ${min} role.`);

    req.operator = principal;
    return true;
  }
}
