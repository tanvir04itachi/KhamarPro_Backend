import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ItemCategory, StockUnit } from '@prisma/client';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const CATEGORIES = Object.values(ItemCategory);
const UNITS = Object.values(StockUnit);

export class ItemDetailsDto {
  @ApiPropertyOptional({ nullable: true, example: '25', description: 'One bag; for items in KG' })
  @IsOptional()
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '10000' })
  readonly packSizeKg?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 1000, description: 'One vial; for items in DOSE' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  readonly dosesPerVial?: number | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'From GET /catalog/products, of the same category',
  })
  @IsOptional()
  @IsUUID('all')
  readonly productId?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 7, description: 'As on the label (FR-HLT-07)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  readonly withdrawalDays?: number | null;

  @ApiPropertyOptional({ nullable: true, example: 90 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(36_500)
  readonly shelfLifeDays?: number | null;
}

export class CreateItemDto extends ItemDetailsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same item again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ example: 'ব্রয়লার গ্রোয়ার ফিড' })
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name!: string;

  @ApiProperty({ enum: ItemCategory })
  @IsIn(CATEGORIES)
  readonly category!: ItemCategory;

  @ApiProperty({ enum: StockUnit, description: 'The unit the stock is kept in; feed is kept in KG' })
  @IsIn(UNITS)
  readonly unit!: StockUnit;
}

export class UpdateItemDto extends ItemDetailsDto {
  @ApiPropertyOptional({ example: 1, description: 'Or If-Match (APIEndpoint §1.6)' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  readonly version?: number;

  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name?: string;

  @ApiPropertyOptional({ enum: ItemCategory })
  @IsOptionalNotNull()
  @IsIn(CATEGORIES)
  readonly category?: ItemCategory;

  @ApiPropertyOptional({ enum: StockUnit, description: 'Only while nothing was bought' })
  @IsOptionalNotNull()
  @IsIn(UNITS)
  readonly unit?: StockUnit;
}

export class ListItemsQuery extends PaginationQuery {
  @ApiPropertyOptional({ enum: ItemCategory })
  @IsOptionalNotNull()
  @IsIn(CATEGORIES)
  readonly category?: ItemCategory;

  @ApiPropertyOptional({ description: 'Part of the name' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 100)
  readonly q?: string;
}

export class ItemResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ enum: ItemCategory }) readonly category!: ItemCategory;
  @ApiProperty({ enum: StockUnit }) readonly unit!: StockUnit;
  @ApiProperty({ type: String, nullable: true, example: '25.000' }) readonly packSizeKg!: string | null;
  @ApiProperty({ type: Number, nullable: true }) readonly dosesPerVial!: number | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly productId!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'As on the label' })
  readonly withdrawalDays!: number | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Approved by an expert for the product; null: not verified (FR-HLT-18)',
  })
  readonly verifiedWithdrawalDays!: number | null;
  @ApiProperty({ type: Number, nullable: true }) readonly shelfLifeDays!: number | null;
  @ApiProperty({ description: 'The product holds a restricted substance (FR-TRC-04)' })
  readonly restricted!: boolean;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
  @ApiProperty() readonly updatedAt!: string;
}
