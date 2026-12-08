import { Controller, Get, Header, Query, ServiceUnavailableException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsOptional, IsString, Length } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { evaluateFlags } from './evaluate';

export class ConfigQueryDto {
  /** A random per-install value the app keeps, so a staged rollout is stable. It says nothing about the person. */
  @IsOptional() @IsString() @Length(8, 128) installId?: string;
}

/**
 * Public, so a signed-out phone and a fresh install get it too (docs/specs/KILL_SWITCH.md). It carries no personal data and nothing is
 * stored about the caller. If the database cannot be read this answers 503, NOT the defaults: a default could switch a killed feature back
 * on, so the app keeps the last answer it had instead.
 */
@Controller('api/v1/config')
export class FlagsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  async get(@Query() q: ConfigQueryDto) {
    const rows = await this.prisma.featureFlag.findMany({ select: { key: true, enabled: true, rolloutPercent: true } }).catch(() => {
      throw new ServiceUnavailableException('Could not read the feature settings. Keep the last ones.');
    });
    return { flags: evaluateFlags(rows, q.installId), fetchedAt: new Date().toISOString() };
  }
}
