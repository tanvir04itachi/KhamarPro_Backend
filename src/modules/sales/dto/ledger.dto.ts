import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BuyerType, PaymentMethod, ProductType } from '@prisma/client';
import { IsUUID } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { FinanceField } from '../../../common/finance/finance-field';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

export class AgingQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only sales and payments of this farm' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;
}

export class LedgerQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only sales and payments of this farm' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;
}

/** What a buyer owes: openingDue + the three ages − advance. */
export class DuesResponse {
  @ApiProperty({ example: '34000.00', description: 'Below zero: the farm owes the buyer' })
  @FinanceField()
  readonly balance!: string;
  @ApiProperty({ example: '2000.00', description: 'Left of the opening balance' })
  @FinanceField()
  readonly openingDue!: string;
  @ApiProperty({ example: '30000.00', description: 'Of sales of the last 30 days' })
  @FinanceField()
  readonly days0To30!: string;
  @ApiProperty({ example: '2000.00' }) @FinanceField() readonly days31To60!: string;
  @ApiProperty({ example: '0.00' }) @FinanceField() readonly over60!: string;
  @ApiProperty({ example: '0.00', description: 'Paid, but not for a sale yet' })
  @FinanceField()
  readonly advance!: string;
}

export class BuyerDuesResponse extends DuesResponse {
  @ApiProperty({ format: 'uuid' }) readonly buyerId!: string;
  @ApiProperty() readonly buyerName!: string;
  @ApiProperty({ enum: BuyerType }) readonly buyerType!: BuyerType;
  @ApiProperty({ type: String, nullable: true }) readonly mobile!: string | null;
}

export class AgingResponse {
  @ApiProperty({ example: '2026-12-31' }) readonly asOf!: string;
  @ApiProperty({ description: 'False: only some farms, and then without the opening balances' })
  readonly complete!: boolean;
  @ApiProperty({ type: [BuyerDuesResponse], description: 'The largest first, at most 200' })
  readonly buyers!: readonly BuyerDuesResponse[];
  @ApiProperty({ example: 12, description: 'Buyers with a debt or an advance' })
  readonly buyerCount!: number;
  @ApiProperty({ type: DuesResponse, description: 'Of all of them' }) readonly totals!: DuesResponse;
}

export const LEDGER_LINES = ['SALE', 'PAYMENT'] as const;

export class LedgerLineResponse {
  @ApiProperty({ enum: LEDGER_LINES }) readonly type!: (typeof LEDGER_LINES)[number];
  @ApiProperty({ format: 'uuid', description: 'Of the sale or the payment' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ example: '2026-12-28' }) readonly date!: string;
  @ApiProperty({ enum: ProductType, nullable: true }) readonly productType!: ProductType | null;
  @ApiProperty({ type: Number, nullable: true }) readonly qtyUnits!: number | null;
  @ApiProperty({ enum: PaymentMethod, nullable: true }) readonly method!: PaymentMethod | null;
  @ApiProperty({ type: String, nullable: true }) readonly reference!: string | null;
  @ApiProperty({ example: '-50000.00', description: 'Sales add to what is owed, payments take off' })
  @FinanceField()
  readonly amount!: string;
  @ApiProperty({ example: '34000.00' }) @FinanceField() readonly balanceAfter!: string;
}

export class BuyerLedgerResponse extends BuyerDuesResponse {
  @ApiProperty({ example: '2026-12-31' }) readonly asOf!: string;
  @ApiProperty({ description: 'False: only some farms, and then without the opening balance' })
  readonly complete!: boolean;
  @ApiProperty({ example: '12000.00', description: 'Before the first line; 0 unless complete' })
  @FinanceField()
  readonly openingBalance!: string;
  @ApiProperty({ type: [LedgerLineResponse], description: 'Newest first, without what was cancelled' })
  readonly lines!: readonly LedgerLineResponse[];
}
