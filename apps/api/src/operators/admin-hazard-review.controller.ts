import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Request, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { buildQueue, decide, digest } from '../hazard-reports/review';
import { OperatorAuthGuard } from './operator-auth.guard';
import type { OperatorPrincipal } from './operator-auth.service';
import { MinRole } from './min-role.decorator';
import { ReviewDecisionDto } from './dto/operator.dto';

type Req = Request & { operator: OperatorPrincipal };

/**
 * The hazard-review queue, through the operator surface (PLAT-13, closes KI-158's "no runner"). Pure transport: the domain logic is the already-built, tested `hazard-reports/review.ts`. The operator is the named reviewer,
 * so every restore/remove is in the AuditLog with who decided. The queue never carries the reporter (buildQueue rounds the position and omits the reporter id).
 */
@Controller('api/v1/admin/hazard-review')
@UseGuards(OperatorAuthGuard)
export class AdminHazardReviewController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('queue')
  @MinRole('reviewer')
  queue() {
    return buildQueue(this.prisma, new Date());
  }

  @Get('digest')
  @MinRole('viewer')
  async digestRoute(@Query('maxAgeHours') maxAgeHours?: string) {
    const hours = maxAgeHours ? Number(maxAgeHours) : 24;
    return digest(this.prisma, new Date(), Number.isFinite(hours) && hours > 0 ? hours : 24);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @MinRole('reviewer')
  restore(@Request() req: Req, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewDecisionDto) {
    return decide(this.prisma, { reportId: id, decision: 'restore', reviewer: `operator:${req.operator.email}`, note: dto.note });
  }

  @Post(':id/remove')
  @HttpCode(200)
  @MinRole('reviewer')
  remove(@Request() req: Req, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewDecisionDto) {
    return decide(this.prisma, { reportId: id, decision: 'remove', reviewer: `operator:${req.operator.email}`, note: dto.note });
  }
}
