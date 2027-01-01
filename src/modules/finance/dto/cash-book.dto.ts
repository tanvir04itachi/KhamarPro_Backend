import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { ExpenseCategory, type PaymentMethod } from '@prisma/client';
import { IsIn, IsUUID } from 'class-validator';

import { FinanceField } from '../../../common/finance/finance-field';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';
import { PrintQuery } from '../../../integrations/pdf';
import { METHODS } from '../../payments';
import { CASH_LINES } from '../domain/cash-book';

export class CashBookQuery {
  @ApiProperty({ format: 'uuid', description: 'One farm is one cash box' })
  @IsUUID('all')
  readonly farmId!: string;

  @ApiPropertyOptional({ example: '2026-12-10', description: 'The day, or the last one; default today' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly date?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'The first day, at most 31 days in all' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ enum: METHODS, description: 'Only this account' })
  @IsOptionalNotNull()
  @IsIn(METHODS)
  readonly method?: PaymentMethod;
}

/** Also takes the language of the page. */
export class CashBookPrintQuery extends IntersectionType(CashBookQuery, PrintQuery) {}

export class CashAmountsResponse {
  @ApiProperty({ example: '32500.00' }) @FinanceField() readonly opening!: string;
  @ApiProperty({ example: '100000.00' }) @FinanceField() readonly received!: string;
  @ApiProperty({ example: '20000.00' }) @FinanceField() readonly spent!: string;
  @ApiProperty({ example: '112500.00' }) @FinanceField() readonly closing!: string;
}

export class CashAccountResponse extends CashAmountsResponse {
  @ApiProperty({ enum: METHODS }) readonly method!: PaymentMethod;
}

export class CashDayResponse extends CashAmountsResponse {
  @ApiProperty({ example: '2026-12-10' }) readonly date!: string;
}

export class CashLineResponse {
  @ApiProperty({ enum: CASH_LINES }) readonly type!: (typeof CASH_LINES)[number];
  @ApiProperty({ format: 'uuid', description: 'Of the payment, expense, batch or power outage' })
  readonly id!: string;
  @ApiProperty({ example: '2026-12-10' }) readonly date!: string;
  @ApiProperty({ description: 'When it was written down' }) readonly recordedAt!: string;
  @ApiProperty({ enum: METHODS }) readonly method!: PaymentMethod;
  @ApiProperty({ type: String, nullable: true, description: 'The buyer or supplier' })
  readonly party!: string | null;
  @ApiProperty({ enum: ExpenseCategory, nullable: true }) readonly category!: ExpenseCategory | null;
  @ApiProperty({ format: 'uuid', type: String, nullable: true }) readonly batchId!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly batchCode!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly reference!: string | null;
  @ApiProperty({ example: '-20000.00', description: 'Below zero: it went out' })
  @FinanceField()
  readonly amount!: string;
  @ApiProperty({ example: '112500.00' }) @FinanceField() readonly balanceAfter!: string;
}

export class CashBookResponse extends CashAmountsResponse {
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ example: '2026-12-10' }) readonly from!: string;
  @ApiProperty({ example: '2026-12-10' }) readonly to!: string;
  @ApiProperty({ enum: METHODS, nullable: true, description: 'Null: all accounts together' })
  readonly method!: PaymentMethod | null;
  @ApiProperty({ type: [CashAccountResponse], description: 'Every account, also with `method`' })
  readonly accounts!: readonly CashAccountResponse[];
  @ApiProperty({ type: [CashDayResponse], description: 'The days on which money moved' })
  readonly days!: readonly CashDayResponse[];
  @ApiProperty({ type: [CashLineResponse], description: 'Oldest first' })
  readonly lines!: readonly CashLineResponse[];
}
