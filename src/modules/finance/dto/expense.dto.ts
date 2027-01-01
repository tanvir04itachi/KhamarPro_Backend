import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AllocationRule, ExpenseCategory } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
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
import { type SharedRule } from '../../../shared/calculations';
import { AMOUNT, METHODS } from '../../payments';

const CATEGORIES = Object.values(ExpenseCategory);
/** DIRECT is what a cost with a batch is; it cannot be chosen. */
export const SHARED_RULES: readonly SharedRule[] = ['DAYS', 'AREA', 'POP_DAYS'];
type Method = (typeof METHODS)[number];

export class PreviewExpenseDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly farmId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'The batch the cost is for. Without one it is shared by the batches of the farm',
  })
  @IsOptional()
  @IsUUID('all')
  readonly batchId?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Of a shared cost of one shed or pond, such as its lease',
  })
  @IsOptional()
  @IsUUID('all')
  readonly unitId?: string | null;

  @ApiProperty({ enum: ExpenseCategory })
  @IsIn(CATEGORIES)
  readonly category!: ExpenseCategory;

  @ApiProperty({ example: '4500.00' })
  @IsDecimalString({ ...AMOUNT, exclusiveMin: true })
  readonly amount!: string;

  @ApiProperty({ example: '2026-12-31', description: 'The day it was paid, not in the future' })
  @IsLocalDate()
  readonly expenseDate!: string;

  @ApiPropertyOptional({
    enum: SHARED_RULES,
    description: 'How it is shared; without it the rule of the category',
  })
  @IsOptionalNotNull()
  @IsIn(SHARED_RULES)
  readonly allocationRule?: SharedRule;

  @ApiPropertyOptional({
    example: '2026-12-01',
    description: 'The days a shared cost is for; else its month',
  })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly periodFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly periodTo?: string;
}

export class CreateExpenseDto extends PreviewExpenseDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same expense again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ enum: METHODS })
  @IsIn(METHODS)
  readonly paymentMethod!: Method;

  @ApiPropertyOptional({ nullable: true, example: 'DESCO 12/26' })
  @IsOptional()
  @IsString()
  @Length(0, 100)
  readonly reference?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  readonly notes?: string | null;
}

export class ListExpensesQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Its own costs and those it has a share of' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly batchId?: string;

  @ApiPropertyOptional({ enum: ExpenseCategory })
  @IsOptionalNotNull()
  @IsIn(CATEGORIES)
  readonly category?: ExpenseCategory;

  @ApiPropertyOptional({ description: 'True: only shared costs; false: only costs of one batch' })
  @IsOptionalNotNull()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  readonly shared?: boolean;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;
}

export class ExpenseShareResponse {
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ example: 'GZP-BRO-2026-01' }) readonly batchCode!: string;
  @ApiProperty({ type: String, nullable: true }) readonly batchName!: string | null;
  @ApiProperty({ example: '1500.00', description: 'Up to today' })
  @FinanceField()
  readonly amount!: string;
}

export class ExpensePreviewResponse {
  @ApiProperty({ enum: AllocationRule }) readonly allocationRule!: AllocationRule;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-01' }) readonly periodFrom!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-31' }) readonly periodTo!: string | null;
  @ApiProperty({
    type: [ExpenseShareResponse],
    description: 'Of a shared cost: what each batch carries up to today. It changes while the period runs',
  })
  readonly shares!: readonly ExpenseShareResponse[];
  @ApiProperty({ example: '0.00', description: 'Nobody carries it: days to come, or without a batch' })
  @FinanceField()
  readonly notShared!: string;
}

export class ExpenseResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ format: 'uuid', type: String, nullable: true }) readonly batchId!: string | null;
  @ApiProperty({ format: 'uuid', type: String, nullable: true }) readonly unitId!: string | null;
  @ApiProperty({ enum: ExpenseCategory }) readonly category!: ExpenseCategory;
  @ApiProperty({ example: '4500.00', description: 'Needs finance.view' })
  @FinanceField()
  readonly amount!: string;
  @ApiProperty({ example: '2026-12-31' }) readonly expenseDate!: string;
  @ApiProperty({ enum: AllocationRule, description: 'DIRECT with a batch' })
  readonly allocationRule!: AllocationRule;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-01' }) readonly periodFrom!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-31' }) readonly periodTo!: string | null;
  @ApiProperty({ enum: METHODS }) readonly paymentMethod!: Method;
  @ApiProperty({ type: String, nullable: true }) readonly reference!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly notes!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelledAt!: string | null;
  @ApiProperty({ format: 'uuid', type: String, nullable: true }) readonly cancelledBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelReason!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty({ format: 'uuid' }) readonly createdBy!: string;
  @ApiProperty() readonly createdAt!: string;
}

/** With its shares; the sync leaves them out, because they change without the expense changing. */
export class ExpenseDetailResponse extends ExpenseResponse {
  @ApiProperty({ type: [ExpenseShareResponse], description: 'Of a shared cost, up to today' })
  readonly shares!: readonly ExpenseShareResponse[];
  @ApiProperty({ example: '0.00', description: 'Nobody carries it: days to come, or without a batch' })
  @FinanceField()
  readonly notShared!: string;
}

export class AllocationRuleDto {
  @ApiProperty({ enum: ExpenseCategory })
  @IsIn(CATEGORIES)
  readonly category!: ExpenseCategory;

  @ApiProperty({ enum: SHARED_RULES, nullable: true, description: 'Null: back to the default' })
  @IsOptional()
  @IsIn(SHARED_RULES)
  readonly rule!: SharedRule | null;
}

export class UpdateAllocationRulesDto {
  @ApiProperty({ type: [AllocationRuleDto], description: 'Categories left out keep their rule' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CATEGORIES.length)
  @ArrayUnique((r: AllocationRuleDto) => r.category)
  @ValidateNested({ each: true })
  @Type(() => AllocationRuleDto)
  readonly rules!: AllocationRuleDto[];
}

export class AllocationRuleResponse {
  @ApiProperty({ enum: ExpenseCategory }) readonly category!: ExpenseCategory;
  @ApiProperty({ enum: SHARED_RULES, description: 'For a cost without a batch' }) readonly rule!: SharedRule;
  @ApiProperty({ description: 'False: chosen by the owner' }) readonly isDefault!: boolean;
}
