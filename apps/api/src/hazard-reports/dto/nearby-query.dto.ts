import { Type } from 'class-transformer';
import { IsInt, IsLatitude, IsLongitude, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { NEARBY_PAGE_MAX, NEARBY_RADIUS_MAX_M, NEARBY_RADIUS_MIN_M } from '@lumo/safety-domain';

/** Query for GET /api/v1/hazard-reports/nearby. Unknown parameters are refused (the global pipe forbids them). */
export class NearbyQueryDto {
  @Type(() => Number) @IsLatitude() lat!: number;
  @Type(() => Number) @IsLongitude() lng!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(NEARBY_RADIUS_MIN_M) @Max(NEARBY_RADIUS_MAX_M) radiusM?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(NEARBY_PAGE_MAX) limit?: number;
  // Opaque to the client: "<reportedAt ms>_<id>".
  @IsOptional() @IsString() @Matches(/^\d{10,16}_[0-9a-f-]{36}$/, { message: 'cursor is not valid' }) cursor?: string;
}
