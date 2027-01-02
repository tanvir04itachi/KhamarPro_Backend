import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DealerProduct } from '@khamarpro/shared';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';

import { IsBdMobile } from '../../../common/validation/is-bd-mobile';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const PRODUCTS = Object.values(DealerProduct);

export class ShopLocationDto {
  @ApiProperty({ example: '24.201000' })
  @IsDecimalString({ scale: 6, min: '-90', max: '90' })
  readonly lat!: string;

  @ApiProperty({ example: '90.478000' })
  @IsDecimalString({ scale: 6, min: '-180', max: '180' })
  readonly lng!: string;
}

/** Fields left out stay; null clears an optional one. */
export class UpdateDealerProfileDto {
  @ApiPropertyOptional({ example: 'আল-আমিন ফিড হাউস', description: 'The name farmers see' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 120)
  @Matches(/\S/)
  readonly shopName?: string;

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

  @ApiPropertyOptional({ type: ShopLocationDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => ShopLocationDto)
  readonly location?: ShopLocationDto | null;

  @ApiPropertyOptional({ enum: PRODUCTS, isArray: true })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayUnique()
  @IsIn(PRODUCTS, { each: true })
  readonly products?: DealerProduct[];

  @ApiPropertyOptional({ type: [String], example: ['কাজী ফিড'] })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(30)
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  readonly brands?: string[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  readonly tradeLicenceNo?: string | null;

  @ApiPropertyOptional({ description: 'The version that was edited, unless sent as If-Match; 0 at first' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(0)
  readonly version?: number;
}

export class DealerProfileResponse {
  @ApiProperty() readonly shopName!: string;
  @ApiProperty({ type: String, nullable: true }) readonly district!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly upazila!: string | null;
  @ApiProperty({ type: ShopLocationDto, nullable: true }) readonly location!: ShopLocationDto | null;
  @ApiProperty({ enum: PRODUCTS, isArray: true }) readonly products!: readonly string[];
  @ApiProperty({ type: [String] }) readonly brands!: readonly string[];
  @ApiProperty({ type: String, nullable: true }) readonly tradeLicenceNo!: string | null;
  @ApiProperty({ description: '0 until the profile is saved for the first time' }) readonly version!: number;
}

export class InviteStaffDto {
  @ApiProperty({ example: '+8801812345678' })
  @IsBdMobile()
  readonly mobile!: string;
}
