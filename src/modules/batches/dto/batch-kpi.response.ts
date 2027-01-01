import { ApiProperty } from '@nestjs/swagger';

import { FinanceField } from '../../../common/auth';

const text = (example: string, description?: string) => ({
  type: String,
  nullable: true,
  example,
  ...(description ? { description } : {}),
});

export class BatchFinanceKpis {
  @ApiProperty({
    example: '40800.00',
    description: 'Placement, feed, medicine, its own expenses and its share of the common ones',
  })
  readonly costToDate!: string;
  @ApiProperty({ example: '6875.00', description: 'Of the feed that came out of the stock' })
  readonly feedCost!: string;
  @ApiProperty({ example: '450.00', description: 'Of the vaccines and medicines out of the stock' })
  readonly healthCost!: string;
  @ApiProperty({ example: '4500.00', description: 'Of the expenses written down for this batch' })
  readonly expenseCost!: string;
  @ApiProperty({ example: '2310.50', description: 'Its share of common expenses and generator fuel, so far' })
  readonly overheadCost!: string;
  @ApiProperty({ example: '136000.00', description: 'Of all sales, after deductions' })
  readonly revenue!: string;
  @ApiProperty({ example: '36000.00', description: 'What the buyers still owe of it' })
  readonly salesDue!: string;
  @ApiProperty(text('28400.00', 'null: needs a market price; ask /profit with a price'))
  readonly projectedProfit!: string | null;
  @ApiProperty(text('118.20', 'Cost so far per kg sold or standing; null without a weight'))
  readonly breakEvenPricePerKg!: string | null;
}

/** APIEndpoint §8.2. A figure that cannot be known yet is null, never zero. */
export class BatchKpiResponse {
  @ApiProperty({ example: '2026-12-18', description: 'Today, or the closing day' }) readonly asOf!: string;
  @ApiProperty({ example: 18 }) readonly ageDays!: number;
  @ApiProperty(text('GROWING', 'From the feed phases of the template')) readonly stage!: string | null;
  @ApiProperty({ example: 953 }) readonly population!: number;
  @ApiProperty() readonly cumMortality!: number;
  @ApiProperty() readonly cumCulls!: number;
  @ApiProperty() readonly lostUnits!: number;
  @ApiProperty() readonly soldUnits!: number;
  @ApiProperty({ example: '4.70' }) readonly mortalityPct!: string;
  @ApiProperty({ example: '95.30' }) readonly livabilityPct!: string;
  @ApiProperty({ example: '1150.000' }) readonly cumFeedKg!: string;
  @ApiProperty(text('0.820', 'null before the first weight sample')) readonly latestAvgWeightKg!:
    string | null;
  @ApiProperty(text('2026-12-18', 'The day of latestAvgWeightKg')) readonly latestSampleDate!: string | null;
  @ApiProperty(text('0.850')) readonly targetAvgWeightKg!: string | null;
  @ApiProperty(text('1.12', 'null before a weight is known')) readonly fcr!: string | null;
  @ApiProperty(text('1.10')) readonly fcrTarget!: string | null;
  @ApiProperty(text('365.7', 'Closed batches with sales')) readonly epef!: string | null;
  @ApiProperty(text('54.20', 'Since placement; needs the weight at placement and a sample'))
  readonly dailyGainG!: string | null;
  @ApiProperty(text('3.85', 'Fish: growth in % per day since placement')) readonly sgr!: string | null;
  @ApiProperty(text('781.460')) readonly biomassKg!: string | null;
  @ApiProperty(text('2026-12-17', 'The last day blocked by approved withdrawal data; may be past'))
  readonly withdrawalBlockedUntil!: string | null;
  @ApiProperty(text('4.2', 'Of the feed in store, for all batches of the farm together'))
  readonly feedDaysRemaining!: string | null;

  @FinanceField()
  @ApiProperty({ type: BatchFinanceKpis, required: false, description: 'Only with finance.view' })
  readonly finance!: BatchFinanceKpis;
}
