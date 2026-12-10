import { Module } from '@nestjs/common';
import { SafetyPlacesController } from './safety-places.controller';
import { SafetyPlacesService } from './safety-places.service';

@Module({ controllers: [SafetyPlacesController], providers: [SafetyPlacesService] })
export class SafetyPlacesModule {}
