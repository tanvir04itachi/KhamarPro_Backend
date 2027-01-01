import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod, SupplierType } from '@prisma/client';
import { IsUUID } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { FinanceField } from '../../../common/finance/finance-field';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

export class SupplierAgingQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only purchases and payments of this farm' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;
}

export class SupplierLedgerQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only purchases and payments of this farm' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;
}

/** What is owed to a supplier: openingDue + the three ages − advance. */
export class SupplierDuesResponse {
  @ApiProperty({ example: '150500.00', description: 'Below zero: the supplier owes the farm' })
  @FinanceField()
  readonly balance!: string;
  @ApiProperty({ example: '7800.00', description: 'Left of the opening balance' })
  @FinanceField()
  readonly openingDue!: string;
  @ApiProperty({ example: '142700.00', description: 'Of purchases of the last 30 days' })
  @FinanceField()
  readonly days0To30!: string;
  @ApiProperty({ example: '0.00' }) @FinanceField() readonly days31To60!: string;
  @ApiProperty({ example: '0.00' }) @FinanceField() readonly over60!: string;
  @ApiProperty({ example: '0.00', description: 'Paid, but not for a purchase yet' })
  @FinanceField()
  readonly advance!: string;
  @ApiProperty({ example: '0.00', description: 'Part of the balance whose due date has passed' })
  @FinanceField()
  readonly overdue!: string;
}

export class SupplierAccountResponse extends SupplierDuesResponse {
  @ApiProperty({ format: 'uuid' }) readonly supplierId!: string;
  @ApiProperty() readonly supplierName!: string;
  @ApiProperty({ enum: SupplierType }) readonly supplierType!: SupplierType;
  @ApiProperty({ type: String, nullable: true }) readonly mobile!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-02',
    description: 'The oldest purchase that is not paid; without the opening balance',
  })
  readonly oldestDueOn!: string | null;
}

export class SupplierAgingResponse {
  @ApiProperty({ example: '2027-01-01' }) readonly asOf!: string;
  @ApiProperty({ description: 'False: only some farms, and then without the opening balances' })
  readonly complete!: boolean;
  @ApiProperty({ type: [SupplierAccountResponse], description: 'The largest first, at most 200' })
  readonly suppliers!: readonly SupplierAccountResponse[];
  @ApiProperty({ example: 4, description: 'Suppliers with a debt or an advance' })
  readonly supplierCount!: number;
  @ApiProperty({ type: SupplierDuesResponse, description: 'Of all of them' })
  readonly totals!: SupplierDuesResponse;
}

export const SUPPLIER_LINES = ['PURCHASE', 'PAYMENT'] as const;

export class SupplierLedgerLineResponse {
  @ApiProperty({ enum: SUPPLIER_LINES }) readonly type!: (typeof SUPPLIER_LINES)[number];
  @ApiProperty({ format: 'uuid', description: 'Of the purchase or the payment' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ example: '2026-12-02' }) readonly date!: string;
  @ApiProperty({ type: String, nullable: true, example: '0.00', description: 'Already in the amount' })
  @FinanceField()
  readonly discount!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-30' }) readonly dueDate!: string | null;
  @ApiProperty({ enum: PaymentMethod, nullable: true }) readonly method!: PaymentMethod | null;
  @ApiProperty({ type: String, nullable: true }) readonly reference!: string | null;
  @ApiProperty({ example: '150500.00', description: 'Purchases add to what is owed, payments take off' })
  @FinanceField()
  readonly amount!: string;
  @ApiProperty({ example: '150500.00' }) @FinanceField() readonly balanceAfter!: string;
}

export class SupplierLedgerResponse extends SupplierAccountResponse {
  @ApiProperty({ example: '2027-01-01' }) readonly asOf!: string;
  @ApiProperty({ description: 'False: only some farms, and then without the opening balance' })
  readonly complete!: boolean;
  @ApiProperty({ example: '7800.00', description: 'Before the first line; 0 unless complete' })
  @FinanceField()
  readonly openingBalance!: string;
  @ApiProperty({
    type: [SupplierLedgerLineResponse],
    description: 'Newest first, without what was cancelled',
  })
  readonly lines!: readonly SupplierLedgerLineResponse[];
}
