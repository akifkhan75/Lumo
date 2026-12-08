import { Injectable, Logger, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import * as argon2 from 'argon2';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { FAMILY_MAX_AGE_MS, REFRESH_TTL_MS, REUSE_GRACE_MS, USED_KEEP_MS, hashRefreshToken, newRefreshToken } from './refresh-tokens';

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  async login(loginDto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: loginDto.email },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await argon2.verify(user.passwordHash, loginDto.password);
    
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const payload = { email: user.email, sub: user.id };
    return {
      token: this.jwtService.sign(payload),
      refreshToken: await this.startFamily(user.id),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
      }
    };
  }

  async register(registerDto: RegisterDto) {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: registerDto.email },
    });

    if (existingUser) {
      throw new BadRequestException('User with this email already exists');
    }

    const passwordHash = await argon2.hash(registerDto.password);
    const resolvedFullName = registerDto.fullName || registerDto.name || 'User';

    const user = await this.prisma.user.create({
      data: {
        email: registerDto.email,
        passwordHash,
        fullName: resolvedFullName,
      },
    });

    const payload = { email: user.email, sub: user.id };
    return {
      token: this.jwtService.sign(payload),
      refreshToken: await this.startFamily(user.id),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
      }
    };
  }

  // ----------------------------------------------------------------- refresh tokens (KI-4)

  /** A new login session: a new family and its first token. */
  private async startFamily(userId: string, now: Date = new Date()): Promise<string> {
    return this.issue(this.prisma, userId, randomUUID(), now, now);
  }

  private async issue(db: Pick<PrismaService, 'refreshToken'>, userId: string, familyId: string, familyStartedAt: Date, now: Date): Promise<string> {
    const token = newRefreshToken();
    await db.refreshToken.create({ data: { userId, familyId, tokenHash: hashRefreshToken(token), expiresAt: new Date(now.getTime() + REFRESH_TTL_MS), familyStartedAt } });
    return token;
  }

  /**
   * Trade a refresh token for a new access token and a NEW refresh token (the old one is used up). Every way it can fail is the same 401, so a caller learns nothing about
   * which tokens exist. A used token presented again after a short grace is replay: the whole family is revoked, which signs that login out everywhere it was copied.
   */
  async refresh(presented: string, now: Date = new Date()) {
    const invalid = () => new UnauthorizedException('Your session has ended. Sign in again.');
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashRefreshToken(presented) } });
    if (!row || row.revokedAt || row.expiresAt <= now || now.getTime() - row.familyStartedAt.getTime() >= FAMILY_MAX_AGE_MS) throw invalid();

    if (row.usedAt) {
      if (now.getTime() - row.usedAt.getTime() > REUSE_GRACE_MS) {
        await this.prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: now } });
        this.logger.warn('a used refresh token was presented again: its login was ended');
        throw invalid();
      }
      // Inside the grace: a retry of a refresh whose answer was lost. It gets a fresh token below, in the same family.
    } else {
      // Claim it atomically: of two requests with one token, one wins; the other is, by definition, inside the grace and falls through to a fresh token too.
      await this.prisma.refreshToken.updateMany({ where: { id: row.id, usedAt: null, revokedAt: null }, data: { usedAt: now } });
    }

    const user = await this.prisma.user.findUnique({ where: { id: row.userId }, select: { id: true, email: true } });
    if (!user) throw invalid();
    const refreshToken = await this.issue(this.prisma, row.userId, row.familyId, row.familyStartedAt, now);
    // Used tokens only need to outlive the reuse they would reveal.
    await this.prisma.refreshToken.deleteMany({ where: { familyId: row.familyId, usedAt: { lt: new Date(now.getTime() - USED_KEEP_MS) } } });
    return { token: this.jwtService.sign({ email: user.email, sub: user.id }), refreshToken };
  }

  /** Sign out: end this login (its whole family). Idempotent, and the same answer for a token that does not exist. */
  async logout(presented: string, now: Date = new Date()): Promise<void> {
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashRefreshToken(presented) }, select: { familyId: true } });
    if (row) await this.prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: now } });
  }
}
