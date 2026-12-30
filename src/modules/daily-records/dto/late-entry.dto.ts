import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LateApprovalStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsIn, IsString, Length, Matches, ValidateNested } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';
import { NegativeStockOverrideDto } from '../../../common/dto/negative-stock.dto';
import { DailyEntryResponse, PersonResponse } from './daily-record.response';

export class ListLateEntriesQuery extends PaginationQuery {
  @ApiPropertyOptional({ enum: LateApprovalStatus, default: LateApprovalStatus.PENDING })
  @IsOptionalNotNull()
  @IsIn(Object.values(LateApprovalStatus))
  readonly status?: LateApprovalStatus;
}

export class ApproveLateEntryDto {
  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 1000)
  readonly note?: string;

  @ApiPropertyOptional({ description: 'When the feed is more than the stock and the entry gives no reason' })
  @IsOptionalNotNull()
  @ValidateNested()
  @Type(() => NegativeStockOverrideDto)
  readonly negativeStockOverride?: NegativeStockOverrideDto;
}

export class RejectLateEntryDto {
  @ApiProperty({ description: 'Why (W-22)' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly note!: string;
}

export class LateEntryResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ enum: LateApprovalStatus }) readonly status!: LateApprovalStatus;
  @ApiProperty({ example: 'BR-2612-01' }) readonly batchCode!: string;
  @ApiProperty({ type: String, nullable: true }) readonly batchName!: string | null;
  @ApiProperty({ type: DailyEntryResponse }) readonly entry!: DailyEntryResponse;
  @ApiProperty({ type: PersonResponse }) readonly requestedBy!: PersonResponse;
  @ApiProperty({ type: PersonResponse, nullable: true }) readonly decidedBy!: PersonResponse | null;
  @ApiProperty({ type: String, nullable: true }) readonly decidedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly note!: string | null;
  @ApiProperty() readonly createdAt!: string;
}
