import { randomBytes } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Request, UseGuards } from '@nestjs/common';
import { OperatorAuthGuard } from './operator-auth.guard';
import { OperatorAuthService, type OperatorPrincipal } from './operator-auth.service';
import { MinRole } from './min-role.decorator';
import { isOperatorRole } from './operator-roles';
import { CreateOperatorDto, OperatorLoginDto } from './dto/operator.dto';

type Req = Request & { operator: OperatorPrincipal };

/** Operator sign-in and (owner-only) operator management. PLAT-13. */
@Controller('api/v1/admin')
export class OperatorsController {
  constructor(private readonly operators: OperatorAuthService) {}

  // Public: the only unauthenticated admin route. Rate-limited by the global throttler.
  @Post('auth/login')
  @HttpCode(200)
  login(@Body() dto: OperatorLoginDto) {
    return this.operators.login(dto.email, dto.password, dto.totp);
  }

  @Get('me')
  @UseGuards(OperatorAuthGuard)
  me(@Request() req: Req) {
    return { id: req.operator.id, email: req.operator.email, role: req.operator.role };
  }

  @Post('operators')
  @UseGuards(OperatorAuthGuard)
  @MinRole('owner')
  async create(@Request() req: Req, @Body() dto: CreateOperatorDto) {
    const password = dto.password ?? randomBytes(18).toString('base64url');
    const role = isOperatorRole(dto.role) ? dto.role : 'viewer';
    return this.operators.create(req.operator.id, dto.email, role, password);
  }

  @Post('operators/:id/disable')
  @HttpCode(200)
  @UseGuards(OperatorAuthGuard)
  @MinRole('owner')
  disable(@Request() req: Req, @Param('id', ParseUUIDPipe) id: string) {
    return this.operators.disable(req.operator.id, id);
  }
}
