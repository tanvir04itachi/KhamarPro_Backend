import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import {
  DealerLedgerType,
  DealerLinkStatus,
  DeductionType,
  DisputeResolution,
  DisputeStatus,
  PricingUnit,
  QtyUnit,
  RepaymentTerm,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
import { ENTRY_TYPES, type EntryType, MAX_AMOUNT } from '../domain/ledger.rules';
import { OWED_BY, type OwedBy } from './link.dto';

const PRICE = { scale: 2, min: '0', max: '9999999.99' };
const PARTIES = ['DEALER', 'FARMER'] as const;
export type LedgerParty = (typeof PARTIES)[number];

export class SupplyLineDto {
  @ApiProperty({ example: 'ব্রয়লার গ্রোয়ার ফিড' })
  @IsString()
  @Length(1, 120)
  @Matches(/\S/)
  readonly itemName!: string;

  @ApiProperty({ example: '50' })
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '1000000' })
  readonly qty!: string;

  @ApiProperty({ enum: QtyUnit, example: 'BAG' })
  @IsIn(Object.values(QtyUnit))
  readonly unit!: QtyUnit;

  @ApiProperty({ example: '3000.00', description: 'Per unit, on credit' })
  @IsDecimalString(PRICE)
  readonly creditPrice!: string;

  @ApiPropertyOptional({ nullable: true, example: '2850.00', description: 'Without credit, where known' })
  @IsOptional()
  @IsDecimalString({ ...PRICE, exclusiveMin: true })
  readonly cashPrice?: string | null;
}

export class BuybackDeductionDto {
  @ApiProperty({ enum: DeductionType })
  @IsIn(Object.values(DeductionType))
  readonly type!: DeductionType;

  @ApiProperty({ example: '500.00' })
  @IsDecimalString({ scale: 2, min: '0', exclusiveMin: true, max: MAX_AMOUNT })
  readonly amount!: string;
}

export class BuybackDto {
  @ApiPropertyOptional({ nullable: true, example: 500 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  readonly qtyUnits?: number | null;

  @ApiProperty({ example: '1000', description: 'On the scale of the dealer' })
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '99999999' })
  readonly weightKg!: string;

  @ApiProperty({ example: '140.00', description: 'Per kg' })
  @IsDecimalString({ ...PRICE, exclusiveMin: true })
  readonly unitPrice!: string;

  @ApiPropertyOptional({ type: [BuybackDeductionDto] })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => BuybackDeductionDto)
  readonly deductions?: BuybackDeductionDto[];
}

export class RecordEntryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same line again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly linkId!: string;

  @ApiProperty({ enum: ENTRY_TYPES, description: 'A REVERSAL has its own route' })
  @IsIn(ENTRY_TYPES)
  readonly type!: EntryType;

  @ApiProperty({ example: '2026-12-02', description: 'Not in the future' })
  @IsLocalDate()
  readonly entryDate!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'A batch the farm shares' })
  @IsOptional()
  @IsUUID('all')
  readonly batchId?: string | null;

  @ApiPropertyOptional({ type: [SupplyLineDto], description: 'Needed for CREDIT_SUPPLY' })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SupplyLineDto)
  readonly lines?: SupplyLineDto[];

  @ApiPropertyOptional({
    example: '150000.00',
    description:
      'Needed for PAYMENT, DISCOUNT and ADJUSTMENT. Worked out for the others; sent along it must be the ' +
      'same. An ADJUSTMENT below zero takes off what the farmer owes',
  })
  @IsOptionalNotNull()
  @IsDecimalString({ scale: 2, min: `-${MAX_AMOUNT}`, max: MAX_AMOUNT })
  readonly amount?: string;

  @ApiPropertyOptional({ type: BuybackDto, nullable: true, description: 'Needed for BUYBACK' })
  @IsOptional()
  @ValidateNested()
  @Type(() => BuybackDto)
  readonly buyback?: BuybackDto | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'BUYBACK: the line the farm wrote for the same animals; this one takes its place. Null: other ' +
      'animals. Left out while there is such a line: 400 buybackRecorded with the lines',
  })
  @IsOptional()
  @IsUUID('all')
  readonly replacesEntryId?: string | null;

  @ApiPropertyOptional({ enum: RepaymentTerm, nullable: true, description: 'Of a CREDIT_SUPPLY' })
  @IsOptional()
  @IsIn(Object.values(RepaymentTerm))
  readonly repayment?: RepaymentTerm | null;

  @ApiPropertyOptional({ nullable: true, example: '2027-01-15', description: 'With BY_DATE' })
  @IsOptional()
  @IsLocalDate()
  readonly dueDate?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Needed for an ADJUSTMENT' })
  @IsOptional()
  @IsString()
  @Length(1, 1000)
  readonly note?: string | null;
}

export class ReverseEntryDto {
  @ApiProperty({ example: 'দুইবার লেখা হয়েছে' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason!: string;
}

export class RaiseDisputeDto {
  @ApiProperty({ example: 'ওজন ১,০০৫ কেজি ছিল' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly note!: string;
}

export class ResolveDisputeDto {
  @ApiProperty({
    enum: DisputeResolution,
    description: 'KEPT: the line was right. CORRECTED: made up for with another line',
  })
  @IsIn(Object.values(DisputeResolution))
  readonly resolution!: DisputeResolution;

  @ApiProperty({ example: 'দুইজনের সামনে আবার মাপা হয়েছে' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly note!: string;
}

export class LedgerPeriodQuery extends PaginationQuery {
  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;
}

export class LedgerQuery extends LedgerPeriodQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly linkId!: string;
}

export class SupplyLineResponse {
  @ApiProperty() readonly itemName!: string;
  @ApiProperty({ example: '50.000' }) readonly qty!: string;
  @ApiProperty({ enum: QtyUnit }) readonly unit!: QtyUnit;
  @ApiProperty({ example: '3000.00' }) readonly creditPrice!: string;
  @ApiProperty({ type: String, nullable: true, example: '2850.00' }) readonly cashPrice!: string | null;
  @ApiProperty({ example: '150000.00' }) readonly lineTotal!: string;
}

export class BuybackResponse {
  @ApiProperty({ type: Number, nullable: true }) readonly qtyUnits!: number | null;
  @ApiProperty({ type: String, nullable: true, example: '1000.000' }) readonly weightKg!: string | null;
  @ApiProperty({ enum: PricingUnit }) readonly pricingUnit!: PricingUnit;
  @ApiProperty({ example: '140.00' }) readonly unitPrice!: string;
  @ApiProperty({ example: '140000.00' }) readonly grossAmount!: string;
  @ApiProperty({ type: [BuybackDeductionDto] })
  readonly deductions!: readonly { readonly type: DeductionType; readonly amount: string }[];
  @ApiProperty({
    type: String,
    nullable: true,
    example: '1005.000',
    description: 'What the farm had written down for the same animals (D-07)',
  })
  readonly farmWeightKg!: string | null;
}

export class DisputeResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ example: 'ওজন ১,০০৫ কেজি ছিল' }) readonly note!: string;
  @ApiProperty() readonly raisedAt!: string;
  @ApiProperty({ enum: DisputeResolution, nullable: true }) readonly resolution!: DisputeResolution | null;
  @ApiProperty({ type: String, nullable: true }) readonly resolutionNote!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly resolvedAt!: string | null;
}

/** The same for the dealer and the farm (FR-DLR-03). */
export class LedgerEntryResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly linkId!: string;
  @ApiProperty({ enum: DealerLedgerType }) readonly type!: DealerLedgerType;
  @ApiProperty({ example: '2026-12-02' }) readonly entryDate!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly batchId!: string | null;
  @ApiProperty({ example: '150000.00' }) readonly amount!: string;
  @ApiProperty({ example: '150000.00', description: 'What it adds to what the farmer owes' })
  readonly balanceEffect!: string;
  @ApiProperty({ type: String, nullable: true }) readonly note!: string | null;
  @ApiProperty({ enum: RepaymentTerm, nullable: true }) readonly repayment!: RepaymentTerm | null;
  @ApiProperty({ type: String, nullable: true }) readonly dueDate!: string | null;
  @ApiProperty({ type: [SupplyLineResponse] }) readonly lines!: readonly SupplyLineResponse[];
  @ApiProperty({ type: BuybackResponse, nullable: true }) readonly buyback!: BuybackResponse | null;
  @ApiProperty({ enum: PARTIES }) readonly recordedBy!: LedgerParty;
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'The line it takes back' })
  readonly reversalOfId!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'The line that took it back' })
  readonly reversedById!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly replacesEntryId!: string | null;
  @ApiProperty({ enum: DisputeStatus }) readonly disputeStatus!: DisputeStatus;
  @ApiProperty({ type: [DisputeResponse] }) readonly disputes!: readonly DisputeResponse[];
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
}

export class AccountSummaryResponse {
  @ApiProperty({ example: '5000.00', description: 'Of the whole account. Below zero: the dealer owes' })
  readonly balance!: string;
  @ApiProperty({ enum: OWED_BY }) readonly owedBy!: OwedBy;
  @ApiProperty({
    example: '7500.00',
    description: 'Paid more because of credit, where a cash price is known',
  })
  readonly creditMarkup!: string;
  @ApiProperty({ type: String, nullable: true, example: '5.26' }) readonly creditMarkupPct!: string | null;
  @ApiProperty({ example: 0 }) readonly openDisputes!: number;
}

/** With the account after it. */
export class SavedEntryResponse extends IntersectionType(LedgerEntryResponse, AccountSummaryResponse) {}

export class LedgerLineResponse extends LedgerEntryResponse {
  @ApiProperty({ example: '5000.00' }) readonly balanceAfter!: string;
}

export class LedgerResponse extends AccountSummaryResponse {
  @ApiProperty({ format: 'uuid' }) readonly linkId!: string;
  @ApiProperty({ enum: DealerLinkStatus }) readonly status!: DealerLinkStatus;
  @ApiProperty({ example: '0.00', description: 'Before `from`; 0.00 without it' })
  readonly openingBalance!: string;
  @ApiProperty({ type: [LedgerLineResponse], description: 'Newest first' })
  readonly lines!: readonly LedgerLineResponse[];
}
