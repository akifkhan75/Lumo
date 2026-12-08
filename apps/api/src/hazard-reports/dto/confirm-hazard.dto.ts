import { IsLatitude, IsLongitude } from 'class-validator';

/** Where the confirmer is, so the server can check they are near the place. Checked and NOT stored. It is the device's own claim: it raises the cost of faking a crowd, it does not prove presence. */
export class ConfirmHazardDto {
  @IsLatitude() latitude!: number;
  @IsLongitude() longitude!: number;
}
