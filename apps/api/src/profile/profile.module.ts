import { Module } from '@nestjs/common';
import { IncidentProfileController, ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';

@Module({ controllers: [ProfileController, IncidentProfileController], providers: [ProfileService] })
export class ProfileModule {}
