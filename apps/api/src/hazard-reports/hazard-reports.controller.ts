import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateHazardReportDto } from './dto/create-hazard-report.dto';
import { NearbyQueryDto } from './dto/nearby-query.dto';
import { ConfirmHazardDto } from './dto/confirm-hazard.dto';
import { FlagHazardDto } from './dto/flag-hazard.dto';
import { Throttle } from '@nestjs/throttler';
import { HazardReportsService } from './hazard-reports.service';

@UseGuards(JwtAuthGuard)
@Controller('api/v1/hazard-reports')
export class HazardReportsController {
  constructor(private readonly hazardReportsService: HazardReportsService) {}

  /** Reports within a radius of a point: PREV-2. Registered before the `:id` routes so `nearby` is never read as an id. */
  @Get('nearby')
  async nearby(@Query() q: NearbyQueryDto) {
    return this.hazardReportsService.nearby(q);
  }

  @Get()
  async findAll(@Query('take', new DefaultValuePipe(50), ParseIntPipe) take: number) {
    return this.hazardReportsService.findAll({ take });
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async create(@Request() req: any, @Body() body: CreateHazardReportDto) {
    // The coordinates come from the request and are validated as real
    // latitude and longitude. The predecessor generated them here with
    // Math.random() against a background image, which meant every report in
    // the database described a place nobody had been to.
    return this.hazardReportsService.create(body, req.user.id);
  }

  @Post(':id/confirm')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async confirm(@Request() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() body: ConfirmHazardDto) {
    return this.hazardReportsService.confirm(id, req.user.id, { latitude: body.latitude, longitude: body.longitude });
  }

  /** Flag a report with a reason from a fixed list. Three different people hide it pending review. */
  @Post(':id/flag')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async flag(@Request() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() body: FlagHazardDto) {
    return this.hazardReportsService.flag(id, req.user.id, body.reason);
  }
}
