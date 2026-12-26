import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';

import { SIGNUP_TENANT_TYPES, type SignupTenantType } from '../domain/signup.rules';

export class SignupDto {
  @ApiProperty({ example: 'st_eyJ…', description: 'From POST /auth/otp/verify for a new number; 15 min' })
  @IsString()
  @Length(10, 4096)
  readonly signupToken!: string;

  @ApiProperty({ example: 'রহিম উদ্দিন' })
  @IsString()
  @Length(1, 100)
  readonly name!: string;

  @ApiProperty({ enum: ['bn', 'en'], example: 'bn' })
  @IsIn(['bn', 'en'])
  readonly language!: 'bn' | 'en';

  @ApiProperty({ enum: ['BN', 'LATN'], example: 'BN' })
  @IsIn(['BN', 'LATN'])
  readonly numerals!: 'BN' | 'LATN';

  @ApiProperty({ enum: SIGNUP_TENANT_TYPES, example: 'FARM' })
  @IsIn(SIGNUP_TENANT_TYPES)
  readonly tenantType!: SignupTenantType;

  @ApiProperty({ example: 'মদিনা খামার' })
  @IsString()
  @Length(1, 120)
  readonly tenantName!: string;

  @ApiProperty({ example: '2026-12-01', description: 'Must be the current statement version (FR-TEN-08)' })
  @IsString()
  @Length(1, 32)
  readonly acceptedDataOwnershipVersion!: string;

  @ApiPropertyOptional({
    example: 'DLR-SELIM-01',
    description: 'Accepted; stored once partner codes exist (FR-BIL-05)',
  })
  @IsOptional()
  @Matches(/^[A-Z0-9-]{3,32}$/)
  readonly partnerCode?: string;
}
