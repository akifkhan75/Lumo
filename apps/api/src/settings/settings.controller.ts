import { Controller, ForbiddenException, Get, Put, Post, HttpCode, Body, UseGuards, Request } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsString, Length } from 'class-validator';
import { UpdateSettingsDto } from './dto/update-settings.dto';

export class CancelPinDto {
  @IsBoolean() enabled!: boolean;
  @IsString() @Length(1, 200) password!: string;
}

@UseGuards(JwtAuthGuard)
@Controller('api/v1/settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  async getSettings(@Request() req: any) {
    return this.settingsService.getSettings(req.user.id);
  }

  /** The person confirms their saved blood type and allergies are still right. Login only. */
  @Post('medical/confirm')
  @HttpCode(200)
  async confirmMedical(@Request() req: any) {
    return this.settingsService.confirmMedical(req.user.id);
  }

  /**
   * Tell the server a cancel PIN is set (or not), so its SOS countdown is long enough to type it. The PIN itself NEVER leaves the phone. Needs the account
   * password again (a phone left unlocked must not be able to turn this off), and says nothing about what the PIN is for.
   */
  @Post('cancel-pin')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async cancelPin(@Request() req: any, @Body() body: CancelPinDto) {
    if (!(await this.settingsService.setCancelPinFlag(req.user.id, body.enabled, body.password))) throw new ForbiddenException('That password is not right. Nothing was changed.');
  }

  @Put()
  async updateSettings(@Request() req: any, @Body() body: UpdateSettingsDto) {
    return this.settingsService.updateSettings(req.user.id, body);
  }
}
