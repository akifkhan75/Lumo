import { IsIn } from 'class-validator';
import { HAZARD_FLAG_REASONS } from '@lumo/safety-domain';

/** A flag carries a reason from a fixed list and nothing else: no free text to quarrel in. */
export class FlagHazardDto {
  @IsIn(HAZARD_FLAG_REASONS as unknown as string[]) reason!: (typeof HAZARD_FLAG_REASONS)[number];
}
