import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AreaUnit, UnitStatus, UnitType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const UNIT_TYPES = Object.values(UnitType);
const UNIT_STATUSES = Object.values(UnitStatus);
const AREA_UNITS = Object.values(AreaUnit);
const MAX_CAPACITY = 2_147_483_647;

export class AreaDto {
  @ApiProperty({ example: '1200', description: 'Above 0, at most 3 decimals' })
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '999999999.999' })
  readonly value!: string;

  @ApiProperty({ enum: AreaUnit, description: 'BIGHA uses the regional size of the tenant (default 33)' })
  @IsIn(AREA_UNITS)
  readonly unit!: AreaUnit;
}

/** Optional details; null clears a value. */
export class UnitDetailsDto {
  @ApiPropertyOptional({ example: 1200, nullable: true, description: 'Birds or fish; required for a SHED' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_CAPACITY)
  readonly capacity?: number | null;

  @ApiPropertyOptional({ example: '1.52', nullable: true })
  @IsOptional()
  @IsDecimalString({ scale: 2, min: '0', exclusiveMin: true, max: '9999.99' })
  readonly depthM?: string | null;

  @ApiPropertyOptional({ example: 'গভীর নলকূপ', nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  readonly waterSource?: string | null;

  @ApiPropertyOptional({ default: false, description: 'FR-BAT-05' })
  @IsOptionalNotNull()
  @IsBoolean()
  readonly allowMultipleActiveBatches?: boolean;
}

export class CreateUnitDto extends UnitDetailsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same unit again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ example: 'শেড ১' })
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name!: string;

  @ApiProperty({ enum: UnitType })
  @IsIn(UNIT_TYPES)
  readonly type!: UnitType;

  @ApiProperty({ type: AreaDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => AreaDto)
  readonly area!: AreaDto;
}

export class UpdateUnitDto extends UnitDetailsDto {
  @ApiPropertyOptional({ example: 1, description: 'Or If-Match (APIEndpoint §1.6)' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  readonly version?: number;

  @ApiPropertyOptional({ example: 'শেড ১' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name?: string;

  @ApiPropertyOptional({ enum: UnitType })
  @IsOptionalNotNull()
  @IsIn(UNIT_TYPES)
  readonly type?: UnitType;

  @ApiPropertyOptional({ type: AreaDto })
  @IsOptionalNotNull()
  @IsDefined()
  @ValidateNested()
  @Type(() => AreaDto)
  readonly area?: AreaDto;
}

export class ChangeUnitStatusDto {
  @ApiProperty({ enum: UnitStatus, example: 'CLEANING' })
  @IsIn(UNIT_STATUSES)
  readonly status!: UnitStatus;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 1000)
  readonly note?: string | null;
}

export class ListUnitsQuery extends PaginationQuery {
  @ApiPropertyOptional({ enum: UnitStatus })
  @IsOptionalNotNull()
  @IsIn(UNIT_STATUSES)
  readonly status?: UnitStatus;
}

export class UnitResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ enum: UnitType }) readonly type!: UnitType;
  @ApiProperty({ nullable: true }) readonly capacity!: number | null;
  @ApiProperty({ type: AreaDto, description: 'As entered' }) readonly area!: AreaDto;
  @ApiProperty({ example: '111.484', description: 'Normalised to m² (FR-FRM-03)' })
  readonly areaSqm!: string;
  @ApiProperty({ nullable: true }) readonly depthM!: string | null;
  @ApiProperty({ nullable: true }) readonly waterSource!: string | null;
  @ApiProperty({ enum: UnitStatus }) readonly status!: UnitStatus;
  @ApiProperty() readonly allowMultipleActiveBatches!: boolean;
  @ApiProperty({ example: '2026-12-01', nullable: true }) readonly lastCycleEnd!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
  @ApiProperty() readonly updatedAt!: string;
}
