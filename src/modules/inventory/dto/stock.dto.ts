import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ItemCategory, MovementType, StockUnit } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { FinanceField } from '../../../common/finance/finance-field';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

export class StockQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly farmId!: string;
}

export class LotsQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Default: every farm the member sees' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;
}

export class ExpiringQuery extends LotsQuery {
  @ApiPropertyOptional({ default: 30, maximum: 365 })
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  readonly withinDays?: number;
}

export class MovementsQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly itemId?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;
}

export class StockItemResponse {
  @ApiProperty({ format: 'uuid' }) readonly itemId!: string;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ enum: ItemCategory }) readonly category!: ItemCategory;
  @ApiProperty({ enum: StockUnit }) readonly unit!: StockUnit;
  @ApiProperty({ type: String, nullable: true }) readonly packSizeKg!: string | null;
  @ApiProperty({ type: Number, nullable: true }) readonly dosesPerVial!: number | null;
  @ApiProperty({ example: '280.000', description: 'Negative: more was used than bought (BR-03)' })
  readonly qtyOnHand!: string;
  @ApiProperty({ example: '55.000000', description: 'Weighted average; needs finance.view' })
  @FinanceField()
  readonly avgCost!: string;
  @ApiProperty({ example: '15400.00' }) @FinanceField() readonly value!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Earliest expiry of what is in stock' })
  readonly nextExpiry!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2.8',
    description: 'At the use of the running batches; null: not eaten in their last 3 recorded days',
  })
  readonly daysRemaining!: string | null;
  @ApiProperty() readonly low!: boolean;
}

export class FeedStockResponse {
  @ApiProperty({ example: '280.000' }) readonly onHandKg!: string;
  @ApiProperty({ example: '100.000', description: 'Running batches, average of their last 3 recorded days' })
  readonly dailyUseKg!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2.8',
    description: 'null: nothing recorded as eaten, or no feed was ever bought here',
  })
  readonly daysRemaining!: string | null;
  @ApiProperty() readonly low!: boolean;
  @ApiProperty({ example: '3' }) readonly lowBelowDays!: string;
}

export class StockResponse {
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ example: '145000.00', description: 'Needs finance.view' })
  @FinanceField()
  readonly totalValue!: string;
  @ApiProperty({ type: FeedStockResponse }) readonly feed!: FeedStockResponse;
  @ApiProperty({ type: [StockItemResponse] }) readonly items!: readonly StockItemResponse[];
}

export class LotResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly itemId!: string;
  @ApiProperty() readonly itemName!: string;
  @ApiProperty({ enum: StockUnit }) readonly unit!: StockUnit;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ type: String, nullable: true }) readonly batchNo!: string | null;
  @ApiProperty({ example: '2026-12-02' }) readonly receivedOn!: string;
  @ApiProperty({ type: String, nullable: true }) readonly expiryDate!: string | null;
  @ApiProperty({ example: '1250.000' }) readonly qtyIn!: string;
  @ApiProperty({ example: '280.000' }) readonly qtyRemaining!: string;
  @ApiProperty({ example: '120.400000', description: 'Landed; needs finance.view' })
  @FinanceField()
  readonly unitCost!: string;
}

export class ExpiringLotResponse extends LotResponse {
  @ApiProperty({ example: 25, description: 'Negative when it has expired' }) readonly daysLeft!: number;
}

export class MovementResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly itemId!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly lotId!: string | null;
  @ApiProperty({ enum: MovementType }) readonly type!: MovementType;
  @ApiProperty({ example: '1250.000', description: 'Negative when it went out' }) readonly qty!: string;
  @ApiProperty({ example: '120.400000', description: 'Needs finance.view' })
  @FinanceField()
  readonly unitCost!: string;
  @ApiProperty({ example: '150500.00' }) @FinanceField() readonly value!: string;
  @ApiProperty({ example: 'PURCHASE' }) readonly refType!: string;
  @ApiProperty({ format: 'uuid' }) readonly refId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly batchId!: string | null;
  @ApiProperty({ format: 'uuid' }) readonly createdBy!: string;
  @ApiProperty({ example: '2026-12-02' }) readonly movedOn!: string;
  @ApiProperty({ type: String, nullable: true }) readonly reason!: string | null;
  @ApiProperty() readonly createdAt!: string;
}

/** For the devices; REST shows it in GET /inventory/stock. */
export class BalanceResponse {
  readonly itemId!: string;
  readonly farmId!: string;
  readonly qtyOnHand!: string;
  @FinanceField() readonly avgCost!: string;
  @FinanceField() readonly value!: string;
}
