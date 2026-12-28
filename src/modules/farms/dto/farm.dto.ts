import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FarmType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';

import { IsBdMobile } from '../../../common/validation/is-bd-mobile';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

export const REGISTRATION_AUTHORITIES = ['DLS', 'DOF'] as const;
export const POWER_BACKUP_TYPES = ['GENERATOR', 'IPS', 'SOLAR', 'NONE'] as const;
const FARM_TYPES = Object.values(FarmType);

export class GeoDto {
  @ApiProperty({ example: '24.201000' })
  @IsDecimalString({ scale: 6, min: '-90', max: '90' })
  readonly lat!: string;

  @ApiProperty({ example: '90.478000' })
  @IsDecimalString({ scale: 6, min: '-180', max: '180' })
  readonly lng!: string;
}

export class RegistrationDto {
  @ApiProperty({ enum: REGISTRATION_AUTHORITIES, description: 'Livestock (DLS) or fisheries (DoF)' })
  @IsIn(REGISTRATION_AUTHORITIES)
  readonly authority!: (typeof REGISTRATION_AUTHORITIES)[number];

  @ApiProperty({ example: 'DLS-12345' })
  @IsString()
  @Length(1, 50)
  readonly number!: string;

  @ApiPropertyOptional({ example: '2027-06-30', nullable: true })
  @IsOptional()
  @IsLocalDate()
  readonly expiresOn?: string | null;
}

export class PowerBackupDto {
  @ApiProperty({ enum: POWER_BACKUP_TYPES })
  @IsIn(POWER_BACKUP_TYPES)
  readonly type!: (typeof POWER_BACKUP_TYPES)[number];

  @ApiPropertyOptional({ example: '5.00', nullable: true })
  @IsOptional()
  @IsDecimalString({ scale: 2, min: '0', exclusiveMin: true, max: '99999' })
  readonly capacityKva?: string | null;
}

/** Optional details; null clears a value. */
export class FarmDetailsDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  readonly unionName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 300)
  readonly address?: string | null;

  @ApiPropertyOptional({ type: GeoDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => GeoDto)
  readonly geo?: GeoDto | null;

  @ApiPropertyOptional({ type: [RegistrationDto], description: 'Replaces the whole list (FR-FRM-11)' })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => RegistrationDto)
  readonly registrations?: RegistrationDto[];

  @ApiPropertyOptional({ type: PowerBackupDto, nullable: true, description: 'FR-FRM-12' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PowerBackupDto)
  readonly powerBackup?: PowerBackupDto | null;

  @ApiPropertyOptional({ example: '+8801712345678', nullable: true })
  @IsOptional()
  @IsBdMobile()
  readonly contactMobile?: string | null;
}

export class CreateFarmDto extends FarmDetailsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same farm again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ example: 'মদিনা পোল্ট্রি' })
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name!: string;

  @ApiProperty({ example: 'গাজীপুর' })
  @IsString()
  @Length(1, 60)
  @Matches(/\S/)
  readonly district!: string;

  @ApiProperty({ example: 'শ্রীপুর' })
  @IsString()
  @Length(1, 60)
  @Matches(/\S/)
  readonly upazila!: string;

  @ApiProperty({ enum: FarmType })
  @IsIn(FARM_TYPES)
  readonly type!: FarmType;
}

export class UpdateFarmDto extends FarmDetailsDto {
  @ApiPropertyOptional({ example: 1, description: 'Or If-Match (APIEndpoint §1.6)' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  readonly version?: number;

  @ApiPropertyOptional({ example: 'মদিনা পোল্ট্রি' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name?: string;

  @ApiPropertyOptional({ example: 'গাজীপুর' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 60)
  @Matches(/\S/)
  readonly district?: string;

  @ApiPropertyOptional({ example: 'শ্রীপুর' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 60)
  @Matches(/\S/)
  readonly upazila?: string;

  @ApiPropertyOptional({ enum: FarmType })
  @IsOptionalNotNull()
  @IsIn(FARM_TYPES)
  readonly type?: FarmType;
}

export class FarmResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ enum: FarmType }) readonly type!: FarmType;
  @ApiProperty() readonly district!: string;
  @ApiProperty() readonly upazila!: string;
  @ApiProperty({ nullable: true }) readonly unionName!: string | null;
  @ApiProperty({ nullable: true }) readonly address!: string | null;
  @ApiProperty({ type: GeoDto, nullable: true }) readonly geo!: GeoDto | null;
  @ApiProperty({ type: [RegistrationDto] }) readonly registrations!: readonly RegistrationDto[];
  @ApiProperty({ type: PowerBackupDto, nullable: true }) readonly powerBackup!: PowerBackupDto | null;
  @ApiProperty({ nullable: true }) readonly contactMobile!: string | null;
  @ApiProperty({ example: 'ACTIVE' }) readonly status!: string;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
  @ApiProperty() readonly updatedAt!: string;
}
