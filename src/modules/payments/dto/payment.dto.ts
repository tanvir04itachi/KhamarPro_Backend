import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentDirection, PaymentMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { FinanceField } from '../../../common/finance/finance-field';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';
import { PARTIES, type Party } from '../domain/party';

export const AMOUNT = { scale: 2, min: '0', exclusiveMin: true, max: '9999999999.99' };
/** Offsetting against a dealer account comes with dealer links. */
export const METHODS = Object.values(PaymentMethod).filter((m) => m !== 'DEALER_OFFSET');

export class PaymentPartDto {
  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Of a buyer. Without saleId and purchaseId: the opening balance',
  })
  @IsOptional()
  @IsUUID('all')
  readonly saleId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Of a supplier' })
  @IsOptional()
  @IsUUID('all')
  readonly purchaseId?: string | null;

  @ApiProperty({ example: '20000.00' })
  @IsDecimalString(AMOUNT)
  readonly amount!: string;
}

export class CreatePaymentDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same payment again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Whose cash it is; it settles sales or purchases of this farm',
  })
  @IsUUID('all')
  readonly farmId!: string;

  @ApiProperty({ enum: PARTIES, description: 'Dealers and workers come later' })
  @IsIn(PARTIES)
  readonly partyType!: Party;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly partyId!: string;

  @ApiProperty({ enum: PaymentDirection, description: 'IN from a buyer, OUT to a supplier' })
  @IsIn(Object.values(PaymentDirection))
  readonly direction!: PaymentDirection;

  @ApiProperty({ example: '50000.00' })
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

  @ApiProperty({ example: '2026-12-28', description: 'Not in the future' })
  @IsLocalDate()
  readonly paidOn!: string;

  @ApiPropertyOptional({
    type: [PaymentPartDto],
    description: 'Left out: the oldest debts first. What is not used stays as an advance',
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PaymentPartDto)
  readonly allocations?: PaymentPartDto[];
}

export class CancelDto {
  @ApiProperty({ example: 'ভুল পরিমাণ লেখা হয়েছে' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason!: string;
}

export class ListPaymentsQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly buyerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly supplierId?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;
}

export class PaymentPartResponse {
  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  readonly saleId!: string | null;
  @ApiProperty({
    format: 'uuid',
    nullable: true,
    type: String,
    description: 'Both null: the opening balance',
  })
  readonly purchaseId!: string | null;
  @ApiProperty({ example: '20000.00' }) @FinanceField() readonly amount!: string;
}

export class PaymentResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ enum: PARTIES }) readonly partyType!: Party;
  @ApiProperty({ format: 'uuid' }) readonly partyId!: string;
  @ApiProperty({ type: String, nullable: true }) readonly partyName!: string | null;
  @ApiProperty({ enum: PaymentDirection }) readonly direction!: PaymentDirection;
  @ApiProperty({ example: '50000.00' }) @FinanceField() readonly amount!: string;
  @ApiProperty({ example: '0.00', description: 'An advance: not used for a debt yet' })
  @FinanceField()
  readonly unallocated!: string;
  @ApiProperty({ enum: PaymentMethod }) readonly method!: PaymentMethod;
  @ApiProperty({ type: String, nullable: true }) readonly reference!: string | null;
  @ApiProperty({ example: '2026-12-28' }) readonly paidOn!: string;
  @ApiProperty({ format: 'uuid', type: String, nullable: true, description: 'Received with this sale' })
  readonly saleId!: string | null;
  @ApiProperty({ format: 'uuid', type: String, nullable: true, description: 'Paid with this purchase' })
  readonly purchaseId!: string | null;
  @ApiProperty({ type: [PaymentPartResponse], description: 'What it settles now' })
  readonly allocations!: readonly PaymentPartResponse[];
  @ApiProperty({ type: String, nullable: true }) readonly cancelledAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelledBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelReason!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty({ format: 'uuid' }) readonly createdBy!: string;
  @ApiProperty() readonly createdAt!: string;
}
