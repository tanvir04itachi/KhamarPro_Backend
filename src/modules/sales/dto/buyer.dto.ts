import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BuyerType } from '@prisma/client';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Min } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { FinanceField } from '../../../common/finance/finance-field';
import { IsBdMobile } from '../../../common/validation/is-bd-mobile';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const TYPES = Object.values(BuyerType);

export class BuyerDetailsDto {
  @ApiPropertyOptional({ example: '+8801712345678', nullable: true })
  @IsOptional()
  @IsBdMobile()
  readonly mobile?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 300)
  readonly address?: string | null;

  @ApiPropertyOptional({ example: '12000.00', default: '0.00', description: 'Owed before the first sale' })
  @IsOptionalNotNull()
  @IsDecimalString({ scale: 2, min: '0', max: '9999999999.99' })
  readonly openingBalance?: string;
}

export class CreateBuyerDto extends BuyerDetailsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same buyer again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ enum: BuyerType })
  @IsIn(TYPES)
  readonly type!: BuyerType;

  @ApiProperty({ example: 'রহিম পাইকার' })
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name!: string;
}

export class UpdateBuyerDto extends BuyerDetailsDto {
  @ApiPropertyOptional({ example: 1, description: 'Or If-Match (APIEndpoint §1.6)' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  readonly version?: number;

  @ApiPropertyOptional({ enum: BuyerType })
  @IsOptionalNotNull()
  @IsIn(TYPES)
  readonly type?: BuyerType;

  @ApiPropertyOptional({ example: 'রহিম পাইকার' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name?: string;
}

export class ListBuyersQuery extends PaginationQuery {
  @ApiPropertyOptional({ enum: BuyerType })
  @IsOptionalNotNull()
  @IsIn(TYPES)
  readonly type?: BuyerType;
}

export class BuyerResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ enum: BuyerType }) readonly type!: BuyerType;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ type: String, nullable: true }) readonly mobile!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly address!: string | null;

  @ApiProperty({ example: '12000.00', description: 'Needs finance.view' })
  @FinanceField()
  readonly openingBalance!: string;

  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
  @ApiProperty() readonly updatedAt!: string;
}
