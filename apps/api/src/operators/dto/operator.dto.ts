import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { OPERATOR_ROLES } from '../operator-roles';

export class OperatorLoginDto {
  @IsString() @IsNotEmpty() @MaxLength(200) email!: string;
  @IsString() @IsNotEmpty() @MaxLength(200) password!: string;
  @Matches(/^\d{6}$/, { message: 'The authenticator code is six digits.' }) totp!: string;
}

export class CreateOperatorDto {
  @IsString() @IsNotEmpty() @MaxLength(200) email!: string;
  @IsIn(OPERATOR_ROLES as unknown as string[]) role!: string;
  // Optional: if omitted, the server makes a strong random one and returns it once.
  @IsOptional() @IsString() @MinLength(16) @MaxLength(200) password?: string;
}

export class ReviewDecisionDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
