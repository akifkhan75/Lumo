import { IsIn, IsLatitude, IsLongitude, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { HAZARD_PUBLIC_TYPES } from '@lumo/safety-domain';

/**
 * A report names a CONDITION OF A PLACE and where it is. There is deliberately NO free text (KI-29): free text is where a hazard report turns into an accusation about a person or a
 * business, and a body that names no one needs no moderation. And the types are only conditions of a place: what people did (theft, harassment, aggression) is not creatable (PREV-1, PREV-6).
 * An unknown field is refused by the global pipe, so a client still sending `description` gets a 400, not silent acceptance.
 */
export class CreateHazardReportDto {
  @IsIn(HAZARD_PUBLIC_TYPES as unknown as string[])
  type!: (typeof HAZARD_PUBLIC_TYPES)[number];

  // Real coordinates, required. The predecessor invented a position on the server because the client had none to send; a report whose location is guessed is worse than no report.
  @IsLatitude()
  latitude!: number;

  @IsLongitude()
  longitude!: number;

  /**
   * Metres. Optional because a device genuinely may not know, and an unknown accuracy must travel as unknown rather than defaulting to a confident number.
   * Capped to keep a useless 50km-radius "fix" out of the map.
   */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10_000)
  accuracyMetres?: number;
}
