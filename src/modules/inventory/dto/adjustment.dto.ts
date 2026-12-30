import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AdjustmentReason, AdjustmentStatus, StockUnit } from '@prisma/client';
import { IsIn, IsString, IsUUID, Length, Matches } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

export class CreateAdjustmentDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same one again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly farmId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly itemId!: string;

  @ApiProperty({
    example: '-25',
    description: 'The difference, in the unit of the item; negative when something is missing',
  })
  @IsDecimalString({ scale: 3, min: '-9999999', max: '9999999' })
  readonly qty!: string;

  @ApiProperty({ enum: AdjustmentReason, description: 'SPOILAGE and THEFT only take away' })
  @IsIn(Object.values(AdjustmentReason))
  readonly reason!: AdjustmentReason;

  @ApiProperty({ example: 'বৃষ্টিতে নষ্ট', description: 'What happened (M-49)' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly note!: string;
}

export class ListAdjustmentsQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

  @ApiPropertyOptional({ enum: AdjustmentStatus })
  @IsOptionalNotNull()
  @IsIn(Object.values(AdjustmentStatus))
  readonly status?: AdjustmentStatus;
}

export class ApproveAdjustmentDto {
  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 1000)
  readonly note?: string;
}

export class RejectAdjustmentDto {
  @ApiProperty({ description: 'Why' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly note!: string;
}

export class AdjustmentResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ format: 'uuid' }) readonly itemId!: string;
  @ApiProperty() readonly itemName!: string;
  @ApiProperty({ enum: StockUnit }) readonly unit!: StockUnit;
  @ApiProperty({ example: '-25.000' }) readonly qty!: string;
  @ApiProperty({ enum: AdjustmentReason }) readonly reason!: AdjustmentReason;
  @ApiProperty() readonly note!: string;
  @ApiProperty({ enum: AdjustmentStatus, description: 'Only APPROVED ones changed the stock' })
  readonly status!: AdjustmentStatus;
  @ApiProperty({ format: 'uuid' }) readonly createdBy!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly decidedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly decidedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly decisionNote!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
}
