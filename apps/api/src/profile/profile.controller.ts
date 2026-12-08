import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Put, Request, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SetSharingDto } from './dto/profile.dto';
import { ProfileService } from './profile.service';

/**
 * LOGIN ONLY (never an emergency token) and never reachable from a journey link. Every route answers 404 until a market is switched on
 * (PROFILE_SHARING_REGIONS): until counsel has reviewed health-data sharing, the feature does not exist.
 */
@Controller('api/v1/profile')
@UseGuards(JwtAuthGuard)
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get('sharing')
  sharing(@Request() req: any) { return this.profile.sharing(req.user.id); }

  @Put('sharing/:contactId')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  set(@Request() req: any, @Param('contactId', new ParseUUIDPipe()) contactId: string, @Body() b: SetSharingDto) {
    return this.profile.setSharing(req.user.id, contactId, b.fields);
  }

  @Delete('sharing')
  @HttpCode(204)
  async revokeAll(@Request() req: any) { await this.profile.revokeAll(req.user.id); }

  @Get('access')
  access(@Request() req: any) { return this.profile.access(req.user.id); }
}

@Controller('api/v1/incidents')
@UseGuards(JwtAuthGuard)
export class IncidentProfileController {
  constructor(private readonly profile: ProfileService) {}

  /** A linked contact's read. 404 for every reason it may not answer. Not cached, and the value is in no other response. */
  @Get(':id/profile')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async read(@Request() req: any, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.profile.readForIncident(req.user.id, id);
  }
}
