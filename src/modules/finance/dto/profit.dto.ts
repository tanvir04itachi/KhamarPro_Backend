import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { BatchStatus } from '@prisma/client';
import { IsIn } from 'class-validator';

import { FinanceField } from '../../../common/finance/finance-field';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';
import { PrintQuery } from '../../../integrations/pdf';
import { AMOUNT } from '../../payments';
import { type Mode, PROFIT_MODES } from '../domain/profit';

const money = (example: string, description?: string) => ({
  type: String,
  nullable: true,
  example,
  ...(description ? { description } : {}),
});
const perCategory = (description: string, example: object) => ({
  type: 'object' as const,
  additionalProperties: { type: 'string' },
  description,
  example,
});

export class ProfitQuery {
  @ApiPropertyOptional({
    enum: PROFIT_MODES,
    default: 'FULL',
    description: 'DIRECT: without the share of common costs',
  })
  @IsOptionalNotNull()
  @IsIn(PROFIT_MODES)
  readonly mode?: Mode;

  @ApiPropertyOptional({ example: '140.00', description: 'Of a running batch: what if it were sold today' })
  @IsOptionalNotNull()
  @IsDecimalString(AMOUNT)
  readonly pricePerKg?: string;
}

/** Also takes the language of the page. */
export class ProfitPrintQuery extends IntersectionType(ProfitQuery, PrintQuery) {}

export class ProfitProjectionResponse {
  @ApiProperty({ example: '140.00' }) @FinanceField() readonly pricePerKg!: string;
  @ApiProperty({ example: '1690.000', description: 'Of the animals that stand there now' })
  readonly biomassKg!: string;
  @ApiProperty({ example: '236600.00', description: 'With what was sold already' })
  @FinanceField()
  readonly revenue!: string;
  @ApiProperty({ example: '28400.00', description: 'Against the costs so far' })
  @FinanceField()
  readonly profit!: string;
}

export class CreditMarkupResponse {
  @ApiProperty({ example: '7500.00' }) @FinanceField() readonly amount!: string;
  @ApiProperty({ example: '5.26', description: '% of the cash price' }) @FinanceField() readonly pct!: string;
}

export class SinceClosingResponse {
  @ApiProperty() readonly closedAt!: string;
  @ApiProperty({ example: '223400.00', description: 'With common costs, in both modes' })
  @FinanceField()
  readonly costAtClosing!: string;
  @ApiProperty({ example: '1250.00', description: 'Below zero: it cost less. The four parts add up to it' })
  @FinanceField()
  readonly change!: string;
  @ApiProperty({ example: '1250.00', description: 'Such as a bill that was entered later' })
  @FinanceField()
  readonly feed!: string;
  @ApiProperty({ example: '0.00' }) @FinanceField() readonly health!: string;
  @ApiProperty({ example: '0.00' }) @FinanceField() readonly expenses!: string;
  @ApiProperty({ example: '0.00', description: 'Its share of common costs' })
  @FinanceField()
  readonly overhead!: string;
}

/** APIEndpoint §16.2. A figure that cannot be known yet is null, never zero. */
export class BatchProfitResponse {
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ example: 'BR-2612-01' }) readonly batchCode!: string;
  @ApiProperty({ type: String, nullable: true }) readonly batchName!: string | null;
  @ApiProperty({ enum: BatchStatus }) readonly status!: BatchStatus;
  @ApiProperty({ example: '2026-12-28', description: 'Today, or the closing day' }) readonly asOf!: string;
  @ApiProperty({ enum: PROFIT_MODES }) readonly mode!: Mode;
  @ApiProperty({ description: 'True while the batch runs: the costs per kg and per animal will change' })
  readonly estimated!: boolean;
  @ApiProperty({ example: '259200.00', description: 'Of all sales, after deductions' })
  @FinanceField()
  readonly revenue!: string;
  @ApiProperty(
    perCategory('By expense category, and ALLOCATED_OVERHEAD; they add up to totalCost', {
      DOC: '40000.00',
      FEED: '158400.00',
      ALLOCATED_OVERHEAD: '0.00',
    }),
  )
  @FinanceField()
  readonly costs!: Readonly<Record<string, string>>;
  @ApiProperty(perCategory('ALLOCATED_OVERHEAD by category; empty with DIRECT', { ELECTRICITY: '2100.00' }))
  @FinanceField()
  readonly allocatedOverhead!: Readonly<Record<string, string>>;
  @ApiProperty({ example: '223400.00' }) @FinanceField() readonly totalCost!: string;
  @ApiProperty({ example: '35800.00', description: 'Revenue less cost so far; below zero: a loss' })
  @FinanceField()
  readonly profit!: string;
  @ApiProperty({ example: '1920.000' }) readonly liveWeightSoldKg!: string;
  @ApiProperty({ example: 960 }) readonly unitsSold!: number;
  @ApiProperty(money('116.35')) @FinanceField() readonly costPerKg!: string | null;
  @ApiProperty(money('232.71', 'Or per fish')) @FinanceField() readonly costPerBird!: string | null;
  @ApiProperty(money('116.35')) @FinanceField() readonly breakEvenPricePerKg!: string | null;
  @ApiProperty(money('1.50')) readonly fcr!: string | null;
  @ApiProperty({ example: '96.00' }) readonly livabilityPct!: string;
  @ApiProperty(money('365.7')) readonly epef!: string | null;
  @ApiProperty({
    type: CreditMarkupResponse,
    nullable: true,
    description: 'Paid more for goods on credit, already in the costs; null without cash prices',
  })
  readonly dealerCreditMarkup!: CreditMarkupResponse | null;
  @ApiProperty({
    type: ProfitProjectionResponse,
    nullable: true,
    description: 'Only for a running batch with a weight, when a price is given',
  })
  readonly projection!: ProfitProjectionResponse | null;
  @ApiProperty({
    type: SinceClosingResponse,
    nullable: true,
    description: 'What changed in the costs after closing; null while the batch runs',
  })
  readonly sinceClosing!: SinceClosingResponse | null;
}
