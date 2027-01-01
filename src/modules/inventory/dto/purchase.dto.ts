import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod, PaymentStatus, QtyUnit, StockUnit } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  ValidateNested,
} from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { FinanceField } from '../../../common/finance/finance-field';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const PRICE = { scale: 2, min: '0', max: '9999999.99' };
const AMOUNT = { scale: 2, min: '0', max: '9999999999.99' };
/** Offsetting against a dealer account comes with dealer links. */
const METHODS = Object.values(PaymentMethod).filter((m) => m !== 'DEALER_OFFSET');

export class PurchaseLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly itemId!: string;

  @ApiProperty({ example: '50' })
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '100000' })
  readonly qty!: string;

  @ApiProperty({ enum: QtyUnit, example: 'BAG', description: 'BAG and VIAL use the pack size of the item' })
  @IsIn(Object.values(QtyUnit))
  readonly qtyUnit!: QtyUnit;

  @ApiProperty({ example: '3000.00', description: 'Per qtyUnit; 0 for goods given free' })
  @IsDecimalString(PRICE)
  readonly unitPrice!: string;

  @ApiPropertyOptional({
    nullable: true,
    example: '2850.00',
    description: 'The price without credit, where known (FR-INV-13)',
  })
  @IsOptional()
  @IsDecimalString({ ...PRICE, exclusiveMin: true })
  readonly cashUnitPrice?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'F-2611' })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  readonly batchNo?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '2027-03-01' })
  @IsOptional()
  @IsLocalDate()
  readonly expiryDate?: string | null;
}

export class CreatePurchaseDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same purchase again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly farmId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly supplierId!: string;

  @ApiProperty({ example: '2026-12-02', description: 'Not in the future' })
  @IsLocalDate()
  readonly purchaseDate!: string;

  @ApiProperty({ type: [PurchaseLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PurchaseLineDto)
  readonly lines!: PurchaseLineDto[];

  @ApiPropertyOptional({ example: '0.00', default: '0.00' })
  @IsOptionalNotNull()
  @IsDecimalString(AMOUNT)
  readonly discount?: string;

  @ApiPropertyOptional({ example: '500.00', default: '0.00', description: 'Part of the total' })
  @IsOptionalNotNull()
  @IsDecimalString(AMOUNT)
  readonly transportCost?: string;

  @ApiProperty({ enum: PaymentStatus })
  @IsIn(Object.values(PaymentStatus))
  readonly paymentStatus!: PaymentStatus;

  @ApiPropertyOptional({ example: '0.00', description: 'Needed for PARTIAL; PAID means the total' })
  @IsOptionalNotNull()
  @IsDecimalString(AMOUNT)
  readonly paidAmount?: string;

  @ApiPropertyOptional({ enum: METHODS, nullable: true, description: 'When something was paid' })
  @IsOptional()
  @IsIn(METHODS)
  readonly paymentMethod?: PaymentMethod | null;

  @ApiPropertyOptional({ nullable: true, example: '2026-12-30', description: 'When something is due' })
  @IsOptional()
  @IsLocalDate()
  readonly dueDate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  readonly notes?: string | null;
}

export class ListPurchasesQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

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

export class PurchaseLineResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly itemId!: string;
  @ApiProperty() readonly itemName!: string;
  @ApiProperty({ example: '50.000' }) readonly qty!: string;
  @ApiProperty({ enum: QtyUnit }) readonly qtyUnit!: QtyUnit;
  @ApiProperty({ example: '1250.000', description: 'In the unit of the item' }) readonly qtyBase!: string;
  @ApiProperty({ enum: StockUnit }) readonly unit!: StockUnit;
  @ApiProperty({ example: '3000.00', description: 'Needs finance.view' })
  @FinanceField()
  readonly unitPrice!: string;
  @ApiProperty({ type: String, nullable: true, example: '2850.00' })
  @FinanceField()
  readonly cashUnitPrice!: string | null;
  @ApiProperty({ example: '150000.00' }) @FinanceField() readonly lineTotal!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '120.400000',
    description: 'Per unit of the item, with transport and discount',
  })
  @FinanceField()
  readonly landedUnitCost!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly batchNo!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly expiryDate!: string | null;
}

export class PurchaseResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ format: 'uuid' }) readonly supplierId!: string;
  @ApiProperty() readonly supplierName!: string;
  @ApiProperty({ example: '2026-12-02' }) readonly purchaseDate!: string;
  @ApiProperty({ type: [PurchaseLineResponse] }) readonly lines!: readonly PurchaseLineResponse[];
  @ApiProperty({ example: '0.00', description: 'Money needs finance.view' })
  @FinanceField()
  readonly discount!: string;
  @ApiProperty({ example: '500.00' }) @FinanceField() readonly transportCost!: string;
  @ApiProperty({ example: '150500.00' }) @FinanceField() readonly total!: string;
  @ApiProperty({ example: '0.00', description: 'Follows the payments to the supplier' })
  @FinanceField()
  readonly paid!: string;
  @ApiProperty({ example: '150500.00' }) @FinanceField() readonly due!: string;
  @ApiProperty({ type: String, nullable: true }) readonly dueDate!: string | null;
  @ApiProperty({ enum: PaymentStatus }) readonly paymentStatus!: PaymentStatus;
  @ApiProperty({ enum: PaymentMethod, nullable: true }) readonly paymentMethod!: PaymentMethod | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '7500.00',
    description: 'Extra cost against the cash price, over the lines that have one',
  })
  @FinanceField()
  readonly creditMarkup!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '5.26' })
  @FinanceField()
  readonly creditMarkupPct!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly notes!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelledAt!: string | null;
  @ApiProperty({ format: 'uuid', type: String, nullable: true }) readonly cancelledBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelReason!: string | null;
  @ApiProperty({ example: 1, description: 'Payments and cancelling change a purchase, nothing else' })
  readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
}
