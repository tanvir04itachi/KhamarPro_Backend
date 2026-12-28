import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AlertSeverity,
  AlertType,
  ItemCategory,
  SpeciesCategory,
  SpeciesGroup,
  TemplateStatus,
} from '@prisma/client';
import { ScheduleItemType } from '@khamarpro/shared';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';

/** A species group (POULTRY, FISH) or one category (BROILER…). */
export type SpeciesFilter = SpeciesGroup | SpeciesCategory;
const SPECIES_FILTERS = [...new Set([...Object.values(SpeciesGroup), ...Object.values(SpeciesCategory)])];

export class SpeciesQuery {
  @ApiPropertyOptional({ enum: SPECIES_FILTERS, description: 'A group or one category' })
  @IsOptional()
  @IsIn(SPECIES_FILTERS)
  readonly category?: SpeciesFilter;
}

export class SymptomsQuery {
  @ApiPropertyOptional({ enum: SPECIES_FILTERS, description: 'A group, or a category for its group' })
  @IsOptional()
  @IsIn(SPECIES_FILTERS)
  readonly speciesCategory?: SpeciesFilter;
}

export class TemplatesQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  readonly speciesId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  readonly breedId?: string;
}

export class ProductsQuery {
  @ApiPropertyOptional({ description: 'Part of the name or generic name' })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  readonly q?: string;

  @ApiPropertyOptional({ enum: ItemCategory })
  @IsOptional()
  @IsIn(Object.values(ItemCategory))
  readonly type?: ItemCategory;
}

export class CatalogVersionResponse {
  @ApiProperty({ example: '2026-12-28.1' }) readonly version!: string;
}

export class BreedResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ type: String, nullable: true }) readonly supplierHint!: string | null;
}

export class SpeciesResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ example: 'BROILER' }) readonly code!: string;
  @ApiProperty({ enum: SpeciesCategory }) readonly category!: SpeciesCategory;
  @ApiProperty({ enum: SpeciesGroup }) readonly group!: SpeciesGroup;
  @ApiProperty() readonly nameBn!: string;
  @ApiProperty() readonly nameEn!: string;
  @ApiProperty({ type: [BreedResponse] }) readonly breeds!: BreedResponse[];
}

export class TemplateResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly speciesId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'null: every breed' })
  readonly breedId!: string | null;
  @ApiProperty() readonly name!: string;
  @ApiProperty() readonly version!: number;
  @ApiProperty({ enum: TemplateStatus, description: 'Anything but APPROVED is not expert-reviewed: say so' })
  readonly status!: TemplateStatus;
  @ApiProperty({ type: String, format: 'date', nullable: true }) readonly effectiveFrom!: string | null;
  @ApiProperty({ description: 'Where the values come from' }) readonly source!: string;
}

/** Targets at one age; null where the source gives none. */
export class CurvePoint {
  @ApiProperty() readonly day!: number;
  @ApiProperty({ example: '190' }) readonly weightG!: string;
  @ApiProperty({ type: String, nullable: true, example: '35' }) readonly feedGPerDay!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '0.90' }) readonly cumFcr!: string | null;
}

export class ScheduleItem {
  @ApiProperty({ example: 'GUMBORO' }) readonly code!: string;
  @ApiProperty({ enum: ScheduleItemType }) readonly type!: ScheduleItemType;
  @ApiProperty() readonly fromDay!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'null: until the batch closes' })
  readonly toDay!: number | null;
  @ApiProperty({ type: Number, nullable: true }) readonly repeatEveryDays!: number | null;
  @ApiProperty() readonly nameBn!: string;
  @ApiProperty() readonly nameEn!: string;
  @ApiProperty({ type: String, nullable: true }) readonly note!: string | null;
}

export class FeedPhase {
  @ApiProperty({ example: 'STARTER' }) readonly code!: string;
  @ApiProperty() readonly fromDay!: number;
  @ApiProperty({ type: Number, nullable: true }) readonly toDay!: number | null;
  @ApiProperty() readonly nameBn!: string;
  @ApiProperty() readonly nameEn!: string;
}

export class TemplateDetailResponse extends TemplateResponse {
  @ApiProperty({ type: [CurvePoint], description: 'By day; empty when there are no targets yet' })
  readonly curves!: CurvePoint[];
  @ApiProperty({ type: [ScheduleItem] }) readonly schedule!: ScheduleItem[];
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'object' },
    description: 'Alert params by alert type that replace the platform defaults',
  })
  readonly thresholds!: Record<string, unknown>;
  @ApiProperty({ type: [FeedPhase] }) readonly feedPhases!: FeedPhase[];
}

export class SymptomResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ enum: SpeciesGroup }) readonly speciesGroup!: SpeciesGroup;
  @ApiProperty() readonly code!: string;
  @ApiProperty() readonly nameBn!: string;
  @ApiProperty() readonly nameEn!: string;
  @ApiProperty({ type: String, nullable: true }) readonly imageUrl!: string | null;
  @ApiProperty({ enum: AlertSeverity, nullable: true }) readonly severity!: AlertSeverity | null;
  @ApiProperty({ description: 'Can point to a notifiable disease' }) readonly notifiable!: boolean;
}

export class MortalityCauseResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty() readonly code!: string;
  @ApiProperty() readonly nameBn!: string;
  @ApiProperty() readonly nameEn!: string;
}

export class ProductResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ enum: ItemCategory }) readonly type!: ItemCategory;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ type: String, nullable: true }) readonly generic!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'null: unknown, never zero' })
  readonly withdrawalDays!: number | null;
  @ApiProperty({ description: 'Approved by the expert owner; only then may it block a sale' })
  readonly withdrawalVerified!: boolean;
  @ApiProperty() readonly restricted!: boolean;
}

export class UnitConversionResponse {
  @ApiProperty({ example: 'MAUND' }) readonly fromUnit!: string;
  @ApiProperty({ example: 'KG' }) readonly toUnit!: string;
  @ApiProperty({ example: '37.3242' }) readonly factor!: string;
  @ApiProperty({ type: String, nullable: true }) readonly region!: string | null;
}

export class AlertDefaultResponse {
  @ApiProperty({ enum: AlertType }) readonly type!: AlertType;
  @ApiProperty({ enum: SpeciesGroup, nullable: true, description: 'null: every species' })
  readonly speciesGroup!: SpeciesGroup | null;
  @ApiProperty({ type: 'object', additionalProperties: true }) readonly params!: Record<string, unknown>;
  @ApiProperty({ enum: AlertSeverity }) readonly severity!: AlertSeverity;
  @ApiProperty() readonly dedupeHours!: number;
}
