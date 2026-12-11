import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { buildNewOperator } from './operator-provisioning';
import { isOperatorRole, type OperatorRole } from './operator-roles';
import { OPERATOR_JWT } from './operators.tokens';
import { verifyTotp } from './totp';

export interface OperatorPrincipal { id: string; email: string; role: OperatorRole }

@Injectable()
export class OperatorAuthService {
  constructor(private readonly prisma: PrismaService, @Inject(OPERATOR_JWT) private readonly jwt: JwtService) {}

  /** Password AND second factor, both required. Every failure is the same generic message, so the response never says which of "no such operator", "wrong password", "wrong code" or "disabled" it was. */
  async login(email: string, password: string, totp: string, now: Date = new Date()): Promise<{ token: string; role: OperatorRole; email: string }> {
    const fail = () => new UnauthorizedException('Invalid operator credentials.');
    const op = await this.prisma.operatorAccount.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!op || op.disabledAt) throw fail();
    if (!isOperatorRole(op.role)) throw fail();
    if (!(await argon2.verify(op.passwordHash, password).catch(() => false))) throw fail();
    if (!verifyTotp(op.totpSecret, totp, now.getTime())) throw fail();
    const token = this.jwt.sign({ sub: op.id, email: op.email, role: op.role });
    return { token, role: op.role, email: op.email };
  }

  /** The operator behind a verified token, or null if gone or disabled since it was issued. Called by the guard on every request. */
  async principalFor(operatorId: string): Promise<OperatorPrincipal | null> {
    const op = await this.prisma.operatorAccount.findUnique({ where: { id: operatorId } });
    if (!op || op.disabledAt || !isOperatorRole(op.role)) return null;
    return { id: op.id, email: op.email, role: op.role };
  }

  /** Owner-only: create an operator. Audited. Returns the one-time password and otpauth URI for the new person to enrol. */
  async create(byOperatorId: string, email: string, role: OperatorRole, password: string): Promise<{ id: string; email: string; role: OperatorRole; password: string; otpauth: string }> {
    if (await this.prisma.operatorAccount.findUnique({ where: { email: email.trim().toLowerCase() } })) {
      throw new ForbiddenException('An operator with that email already exists.');
    }
    const { data, otpauth } = await buildNewOperator(email, role, password);
    const created = await this.prisma.$transaction(async (tx) => {
      const op = await tx.operatorAccount.create({ data });
      await tx.auditLog.create({ data: { actorId: byOperatorId, action: 'operator.created', subjectType: 'OperatorAccount', subjectId: op.id, metadata: { email: op.email, role } } });
      return op;
    });
    return { id: created.id, email: created.email, role, password, otpauth };
  }

  /** Owner-only: lock an operator out immediately. Audited. */
  async disable(byOperatorId: string, operatorId: string): Promise<{ id: string; disabled: true }> {
    const op = await this.prisma.operatorAccount.findUnique({ where: { id: operatorId } });
    if (!op) throw new ForbiddenException('No such operator.');
    await this.prisma.$transaction(async (tx) => {
      await tx.operatorAccount.update({ where: { id: operatorId }, data: { disabledAt: new Date() } });
      await tx.auditLog.create({ data: { actorId: byOperatorId, action: 'operator.disabled', subjectType: 'OperatorAccount', subjectId: operatorId, metadata: { email: op.email } } });
    });
    return { id: operatorId, disabled: true };
  }
}
