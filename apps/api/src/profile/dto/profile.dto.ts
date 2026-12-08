import { ArrayUnique, IsArray, IsIn } from 'class-validator';

export const PROFILE_FIELDS = ['bloodType', 'allergies'] as const;
export type ProfileFieldName = (typeof PROFILE_FIELDS)[number];

/** The whole set of fields one contact may read. It REPLACES the previous set; an empty list means none. */
export class SetSharingDto {
  @IsArray() @ArrayUnique() @IsIn(PROFILE_FIELDS, { each: true }) fields!: ProfileFieldName[];
}
