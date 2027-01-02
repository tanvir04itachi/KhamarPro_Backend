import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DeductionType, PaymentMethod, PricingUnit, ProductType, SaleChannel } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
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
import { FinanceField } from '../../../common/finance/finance-field';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';
import { WithdrawalProductResponse } from '../../health';
import { AMOUNT, METHODS } from '../../payments';

const PRODUCTS = Object.values(ProductType);
/** Selling to a contract company comes with that module. */
const CHANNELS = ['DIRECT', 'ARATDAR', 'DEALER_BUYBACK'] as const satisfies SaleChannel[];
const WEIGHT = { scale: 3, min: '0', exclusiveMin: true, max: '99999999' };
const MAX_UNITS = 10_000_000;

export class SaleDeductionDto {
  @ApiProperty({ enum: DeductionType })
  @IsIn(Object.values(DeductionType))
  readonly type!: DeductionType;

  @ApiProperty({ example: '1200.00' })
  @IsDecimalString(AMOUNT)
  readonly amount!: string;
}

export class PaymentReceivedDto {
  @ApiProperty({ example: '50000.00', description: 'At most the net amount' })
  @IsDecimalString(AMOUNT)
  readonly amount!: string;

  @ApiProperty({ enum: METHODS })
  @IsIn(METHODS)
  readonly method!: PaymentMethod;

  @ApiPropertyOptional({ nullable: true, example: '8N7A6B5C' })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  readonly reference?: string | null;
}

export class WithdrawalOverrideDto {
  @ApiProperty({ example: 'ভেটের লিখিত অনুমতি আছে' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason!: string;
}

export class CreateSaleDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same sale again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly buyerId!: string;

  @ApiProperty({ example: '2026-12-28' })
  @IsLocalDate()
  readonly saleDate!: string;

  @ApiProperty({ enum: ProductType })
  @IsIn(PRODUCTS)
  readonly productType!: ProductType;

  @ApiPropertyOptional({ default: false, description: 'The last sale of the animals of this batch' })
  @IsOptionalNotNull()
  @IsBoolean()
  readonly isFinal?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    example: 480,
    description: 'Needed for animals and prices per piece',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_UNITS)
  readonly qtyUnits?: number | null;

  @ApiPropertyOptional({ nullable: true, example: '962.500' })
  @IsOptional()
  @IsDecimalString(WEIGHT)
  readonly farmWeightKg?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '958.000' })
  @IsOptional()
  @IsDecimalString(WEIGHT)
  readonly buyerWeightKg?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '960.000',
    description: 'What both agreed on (FR-SAL-12). Needed for animals and prices by weight',
  })
  @IsOptional()
  @IsDecimalString(WEIGHT)
  readonly settlementWeightKg?: string | null;

  @ApiProperty({ enum: PricingUnit })
  @IsIn(Object.values(PricingUnit))
  readonly pricingUnit!: PricingUnit;

  @ApiProperty({ example: '135.00' })
  @IsDecimalString({ scale: 2, min: '0', exclusiveMin: true, max: '9999999.99' })
  readonly unitPrice!: string;

  @ApiPropertyOptional({ type: [SaleDeductionDto] })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SaleDeductionDto)
  readonly deductions?: SaleDeductionDto[];

  @ApiPropertyOptional({ enum: CHANNELS, default: 'DIRECT' })
  @IsOptionalNotNull()
  @IsIn(CHANNELS)
  readonly channel?: SaleChannel;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Needed for DEALER_BUYBACK: the whole net amount takes off what is owed to this dealer',
  })
  @IsOptional()
  @IsUUID('all')
  readonly dealerLinkId?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'DEALER_BUYBACK: the line the dealer wrote for these animals, with the same amount. Null: other ' +
      'animals. Left out while there is such a line: 400 buybackRecorded with the lines',
  })
  @IsOptional()
  @IsUUID('all')
  readonly dealerEntryId?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'DHA-METRO-TA-11-2233' })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  readonly vehicleNo?: string | null;

  @ApiPropertyOptional({ type: PaymentReceivedDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => PaymentReceivedDto)
  readonly paymentReceived?: PaymentReceivedDto | null;

  @ApiPropertyOptional({
    type: WithdrawalOverrideDto,
    nullable: true,
    description: 'Sell within a withdrawal period (OWNER only, BR-04)',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => WithdrawalOverrideDto)
  readonly withdrawalOverride?: WithdrawalOverrideDto | null;

  @ApiPropertyOptional({ description: 'A vet was asked about medicines without approved data (AC-24)' })
  @IsOptionalNotNull()
  @IsBoolean()
  readonly withdrawalUnverifiedConfirmed?: boolean;

  @ApiPropertyOptional({
    example: '2026-12-28T04:02:11Z',
    description: 'When it was written on the device; decides whether it is late',
  })
  @IsOptionalNotNull()
  @IsISO8601({ strict: true })
  @Matches(/T.*(Z|[+-]\d{2}:\d{2})$/)
  readonly clientCreatedAt?: string;
}

export class SalePreflightDto {
  @ApiPropertyOptional({ example: '2026-12-28', description: 'Today when left out' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly saleDate?: string;

  @ApiPropertyOptional({ enum: ProductType, description: 'The live animals of the batch when left out' })
  @IsOptionalNotNull()
  @IsIn(PRODUCTS)
  readonly productType?: ProductType;

  @ApiPropertyOptional({ example: 480 })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  @Max(MAX_UNITS)
  readonly qtyUnits?: number;
}

export class ListSalesQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly batchId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly buyerId?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;
}

export class SaleWithdrawalResponse {
  @ApiProperty({ description: 'Approved data forbids the sale (BR-04)' }) readonly blocked!: boolean;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-31', description: 'The last day' })
  readonly blockedUntil!: string | null;
  @ApiProperty({ description: 'The sale needs withdrawalUnverifiedConfirmed (AC-24)' })
  readonly needsVetConfirmation!: boolean;
  @ApiProperty({ type: String, nullable: true }) readonly unverifiedUntil!: string | null;
  @ApiProperty({ type: [WithdrawalProductResponse] })
  readonly products!: readonly WithdrawalProductResponse[];
}

export class SalePreflightResponse {
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ example: '2026-12-28' }) readonly saleDate!: string;
  @ApiProperty({ enum: ProductType }) readonly productType!: ProductType;
  @ApiProperty({ example: 953 }) readonly population!: number;
  @ApiProperty({ type: Number, nullable: true, example: 473, description: 'Null without qtyUnits' })
  readonly populationAfter!: number | null;
  @ApiProperty({ description: 'More than there are' }) readonly populationExceeded!: boolean;
  @ApiProperty({ type: SaleWithdrawalResponse, nullable: true, description: 'Null: no period applies' })
  readonly withdrawal!: SaleWithdrawalResponse | null;
  @ApiProperty({ description: 'The member may sell within a withdrawal period, with a reason' })
  readonly mayOverride!: boolean;
}

export class SaleDeductionResponse {
  @ApiProperty({ enum: DeductionType }) readonly type!: DeductionType;
  @ApiProperty({ example: '1200.00' }) @FinanceField() readonly amount!: string;
}

export class SaleResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ format: 'uuid' }) readonly buyerId!: string;
  @ApiProperty() readonly buyerName!: string;
  @ApiProperty({ example: '2026-12-28' }) readonly saleDate!: string;
  @ApiProperty({ enum: ProductType }) readonly productType!: ProductType;
  @ApiProperty() readonly isFinal!: boolean;
  @ApiProperty({ type: Number, nullable: true }) readonly qtyUnits!: number | null;
  @ApiProperty({ type: String, nullable: true, example: '962.500' }) readonly farmWeightKg!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '958.000' }) readonly buyerWeightKg!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '960.000' })
  readonly settlementWeightKg!: string | null;
  @ApiProperty({ enum: PricingUnit }) readonly pricingUnit!: PricingUnit;
  @ApiProperty({ example: '135.00', description: 'Money needs finance.view' })
  @FinanceField()
  readonly unitPrice!: string;
  @ApiProperty({ example: '129600.00' }) @FinanceField() readonly grossAmount!: string;
  @ApiProperty({ type: [SaleDeductionResponse] }) readonly deductions!: readonly SaleDeductionResponse[];
  @ApiProperty({ example: '1700.00' }) @FinanceField() readonly deductionTotal!: string;
  @ApiProperty({ example: '127900.00' }) @FinanceField() readonly netAmount!: string;
  @ApiProperty({ example: '50000.00' }) @FinanceField() readonly paid!: string;
  @ApiProperty({ example: '77900.00' }) @FinanceField() readonly due!: string;
  @ApiProperty({ enum: SaleChannel }) readonly channel!: SaleChannel;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly dealerLinkId!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Its line in that account' })
  readonly dealerEntryId!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly vehicleNo!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Why it was sold within a withdrawal period' })
  readonly withdrawalOverrideReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly withdrawalOverrideBy!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'The last day of that period' })
  readonly withdrawalBlockedUntil!: string | null;
  @ApiProperty() readonly withdrawalUnverifiedConfirmed!: boolean;
  @ApiProperty({ type: String, nullable: true }) readonly cancelledAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelledBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelReason!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty({ format: 'uuid' }) readonly createdBy!: string;
  @ApiProperty() readonly createdAt!: string;
}

export class SavedSaleResponse extends SaleResponse {
  @ApiProperty({ example: 473, description: 'Living animals of the batch after it' })
  readonly populationAfter!: number;
}
