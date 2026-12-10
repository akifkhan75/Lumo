import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { NearbyPlacesQueryDto } from './dto/nearby-places-query.dto';
import { SafetyPlacesService } from './safety-places.service';

/** PREV-4. Read-only: there is no route to add, change or remove a place. Entries arrive through `places:import`. */
@Controller('api/v1/safety-places')
@UseGuards(JwtAuthGuard)
export class SafetyPlacesController {
  constructor(private readonly places: SafetyPlacesService) {}

  @Get('nearby')
  nearby(@Query() q: NearbyPlacesQueryDto) {
    return this.places.nearby(q);
  }
}
