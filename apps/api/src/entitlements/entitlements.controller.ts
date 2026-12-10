import { Controller, Get, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EntitlementsService } from './entitlements.service';

/** PLAT-10. Read-only: nothing here buys, changes or cancels a plan. */
@Controller('api/v1/entitlements')
@UseGuards(JwtAuthGuard)
export class EntitlementsController {
  constructor(private readonly entitlements: EntitlementsService) {}

  @Get()
  mine(@Request() req: { user: { id: string } }) {
    return this.entitlements.summary(req.user.id);
  }
}
