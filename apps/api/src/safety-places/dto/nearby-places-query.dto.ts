import { Type } from 'class-transformer';
import { IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, Max, Min } from 'class-validator';
import { NEARBY_RADIUS_MAX_M, NEARBY_RADIUS_MIN_M } from '@lumo/safety-domain';
import { PLACE_KINDS, PLACE_TIERS } from '../tiers';

/** Query for GET /api/v1/safety-places/nearby. Unknown parameters are refused by the global pipe. */
export class NearbyPlacesQueryDto {
  @Type(() => Number) @IsLatitude() lat!: number;
  @Type(() => Number) @IsLongitude() lng!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(NEARBY_RADIUS_MIN_M) @Max(NEARBY_RADIUS_MAX_M) radiusM?: number;
  @IsOptional() @IsIn(PLACE_KINDS as unknown as string[]) kind?: string;
  // Lets a person ask for only the sources they trust; the default shows every tier, each labelled.
  @IsOptional() @IsIn(PLACE_TIERS as unknown as string[]) tier?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}
