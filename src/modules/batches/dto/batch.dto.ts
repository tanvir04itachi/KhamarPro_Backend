import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BatchStatus, CultureMode, FundingType } from '@prisma/client';
import { ExpenseCategory } from '@khamarpro/shared';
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
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

/** Keeps quantity × unit cost inside numeric(15,2). */
const MAX_QTY = 10_000_000;
const FUNDING = [FundingType.CASH, FundingType.DEALER_CREDIT];
const UNIT_COST = { scale: 2, min: '0', max: '99999.99' };
const AMOUNT = { scale: 2, min: '0', exclusiveMin: true, max: '999999999.99' };
const AVG_WEIGHT = { scale: 3, min: '0', exclusiveMin: true, max: '9999.999' };

export class ExtraCostDto {
  @ApiProperty({ enum: ExpenseCategory, example: 'TRANSPORT' })
  @IsIn(Object.values(ExpenseCategory))
  readonly category!: ExpenseCategory;

  @ApiProperty({ example: '800.00' })
  @IsDecimalString(AMOUNT)
  readonly amount!: string;
}

/** Optional details of a batch; null clears a value. */
export class BatchDetailsDto {
  @ApiPropertyOptional({ nullable: true, example: 'শীতের ব্যাচ' })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'A breed of the species' })
  @IsOptional()
  @IsUUID()
  readonly breedId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Who sold the birds or fish' })
  @IsOptional()
  @IsUUID('all')
  readonly sourceSupplierId?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'HATCH-2611-A' })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  readonly supplierBatchRef?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 1000)
  readonly notes?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '0.042' })
  @IsOptional()
  @IsDecimalString(AVG_WEIGHT)
  readonly initialAvgWeightKg?: string | null;

  @ApiPropertyOptional({ type: [ExtraCostDto], description: 'Transport and other placement costs' })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ExtraCostDto)
  readonly extraCosts?: ExtraCostDto[];
}

export class CreateBatchDto extends BatchDetailsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same batch again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly farmId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly unitId!: string;

  @ApiProperty({ format: 'uuid', description: 'From GET /catalog/species' })
  @IsUUID()
  readonly speciesId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Default: the template in use for the breed' })
  @IsOptionalNotNull()
  @IsUUID()
  readonly templateId?: string;

  @ApiProperty({ example: '2026-12-01', description: 'Day of placement (age 0); not in the future' })
  @IsLocalDate()
  readonly startDate!: string;

  @ApiProperty({ example: 1000 })
  @IsInt()
  @Min(1)
  @Max(MAX_QTY)
  readonly initialQty!: number;

  @ApiProperty({ example: '40.00', description: 'Per bird or fish' })
  @IsDecimalString(UNIT_COST)
  readonly unitCost!: string;

  @ApiPropertyOptional({
    enum: FUNDING,
    default: FundingType.CASH,
    description: 'CONTRACT comes with contracts',
  })
  @IsOptionalNotNull()
  @IsIn(FUNDING)
  readonly fundingType?: FundingType;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Needed for DEALER_CREDIT (FR-BAT-14): an ACTIVE dealer of GET /dealer-accounts',
  })
  @IsOptional()
  @IsUUID('all')
  readonly dealerLinkId?: string | null;

  @ApiPropertyOptional({
    enum: [CultureMode.SINGLE_CYCLE],
    default: CultureMode.SINGLE_CYCLE,
    description: 'ROLLING comes with Release 1.0',
  })
  @IsOptionalNotNull()
  @IsIn([CultureMode.SINGLE_CYCLE])
  readonly cultureMode?: CultureMode;
}

export class UpdateBatchDto extends BatchDetailsDto {
  @ApiPropertyOptional({ example: 1, description: 'Or If-Match (APIEndpoint §1.6)' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  readonly version?: number;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'OWNER, with a reason' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly startDate?: string;

  @ApiPropertyOptional({ example: 1000, description: 'OWNER, with a reason' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  @Max(MAX_QTY)
  readonly initialQty?: number;

  @ApiPropertyOptional({ example: '40.00', description: 'OWNER, with a reason' })
  @IsOptionalNotNull()
  @IsDecimalString(UNIT_COST)
  readonly unitCost?: string;

  @ApiPropertyOptional({ description: 'Required when a placement figure changes' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason?: string;
}

export class ListBatchesQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

  @ApiPropertyOptional({ enum: BatchStatus })
  @IsOptionalNotNull()
  @IsIn(Object.values(BatchStatus))
  readonly status?: BatchStatus;

  @ApiPropertyOptional({ format: 'uuid', description: 'Species id' })
  @IsOptionalNotNull()
  @IsUUID()
  readonly species?: string;
}
