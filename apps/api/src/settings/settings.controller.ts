import { Controller, Get, Put, Post, HttpCode, Body, UseGuards, Request } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UpdateSettingsDto } from './dto/update-settings.dto';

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

  @Put()
  async updateSettings(@Request() req: any, @Body() body: UpdateSettingsDto) {
    return this.settingsService.updateSettings(req.user.id, body);
  }
}
