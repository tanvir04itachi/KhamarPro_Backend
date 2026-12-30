import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SupplierType } from '@prisma/client';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Min } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { FinanceField } from '../../../common/finance/finance-field';
import { IsBdMobile } from '../../../common/validation/is-bd-mobile';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const TYPES = Object.values(SupplierType);

export class SupplierDetailsDto {
  @ApiPropertyOptional({ example: '+8801712345678', nullable: true })
  @IsOptional()
  @IsBdMobile()
  readonly mobile?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 300)
  readonly address?: string | null;

  @ApiPropertyOptional({ example: '7800.00', default: '0.00', description: 'Owed before the first purchase' })
  @IsOptionalNotNull()
  @IsDecimalString({ scale: 2, min: '0', max: '9999999999.99' })
  readonly openingBalance?: string;
}

export class CreateSupplierDto extends SupplierDetailsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same supplier again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ enum: SupplierType })
  @IsIn(TYPES)
  readonly type!: SupplierType;

  @ApiProperty({ example: 'আল-আমিন ফিড হাউস' })
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name!: string;
}

export class UpdateSupplierDto extends SupplierDetailsDto {
  @ApiPropertyOptional({ example: 1, description: 'Or If-Match (APIEndpoint §1.6)' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  readonly version?: number;

  @ApiPropertyOptional({ enum: SupplierType })
  @IsOptionalNotNull()
  @IsIn(TYPES)
  readonly type?: SupplierType;

  @ApiPropertyOptional({ example: 'আল-আমিন ফিড হাউস' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly name?: string;
}

export class ListSuppliersQuery extends PaginationQuery {
  @ApiPropertyOptional({ enum: SupplierType })
  @IsOptionalNotNull()
  @IsIn(TYPES)
  readonly type?: SupplierType;
}

export class SupplierResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ enum: SupplierType }) readonly type!: SupplierType;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ type: String, nullable: true }) readonly mobile!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly address!: string | null;

  @ApiProperty({ example: '7800.00', description: 'Needs finance.view' })
  @FinanceField()
  readonly openingBalance!: string;

  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
  @ApiProperty() readonly updatedAt!: string;
}
