import { Injectable } from '@nestjs/common';
import {
  type AlertSeverity,
  type AlertType,
  type BatchTemplate,
  type BatchTemplateVersion,
  type ItemCategory,
  SpeciesGroup,
  type OfficeKind,
} from '@prisma/client';
import { speciesGroupOf } from '@khamarpro/shared';

import { DomainError } from '../../../shared/errors/domain-error';
import {
  type AlertDefaultResponse,
  type CatalogVersionResponse,
  type CurvePoint,
  type FeedPhase,
  type MortalityCauseResponse,
  type ProductResponse,
  type ProductsQuery,
  type ScheduleItem,
  type SpeciesFilter,
  type SpeciesResponse,
  type SymptomResponse,
  type TemplateDetailResponse,
  type TemplateResponse,
  type TemplatesQuery,
  type UnitConversionResponse,
} from '../dto/catalog.dto';
import { CatalogRepository } from '../repositories/catalog.repository';

/** Something to do or to try, in the words of the expert who entered it. */
export interface AdviceItem {
  readonly key: string;
  readonly textBn: string;
  readonly textEn: string;
}

/** An alert rule of the platform (DomainModel §6). `group` null: every species without a rule of its own. */
export interface AlertRule {
  readonly type: AlertType;
  readonly group: SpeciesGroup | null;
  readonly severity: AlertSeverity;
  readonly dedupeHours: number;
  readonly params: Readonly<Record<string, unknown>>;
  readonly checklist: readonly AdviceItem[];
  readonly suggestions: readonly AdviceItem[];
}

/** FISH is both a group and a category; as a filter it means the group, shrimp included. */
const isGroup = (filter: SpeciesFilter): filter is SpeciesGroup => Object.hasOwn(SpeciesGroup, filter);

@Injectable()
export class CatalogService {
  constructor(private readonly catalog: CatalogRepository) {}

  async version(): Promise<CatalogVersionResponse> {
    return { version: await this.catalog.version() };
  }

  async species(filter?: SpeciesFilter): Promise<SpeciesResponse[]> {
    const where = !filter ? {} : isGroup(filter) ? { group: filter } : { category: filter };
    return (await this.catalog.species(where)).map((s) => ({
      id: s.id,
      code: s.code,
      category: s.category,
      group: s.group,
      nameBn: s.nameBn,
      nameEn: s.nameEn,
      breeds: s.breeds.map((b) => ({ id: b.id, name: b.name, supplierHint: b.supplierHint })),
    }));
  }

  async templates(query: TemplatesQuery): Promise<TemplateResponse[]> {
    const rows = await this.catalog.templates(query.speciesId, query.breedId);
    return rows.flatMap((t) => (t.active ? [templateView(t, t.active)] : []));
  }

  async template(id: string): Promise<TemplateDetailResponse> {
    const row = await this.catalog.template(id);
    if (!row?.active) throw new DomainError('NOT_FOUND');
    const v = row.active;
    // The shapes are the ones the admin editor and the seed write; the database checks array or object.
    return {
      ...templateView(row, v),
      curves: v.curves as unknown as CurvePoint[],
      schedule: v.schedule as unknown as ScheduleItem[],
      thresholds: v.thresholds as Record<string, unknown>,
      feedPhases: v.feedPhases as unknown as FeedPhase[],
    };
  }

  /** Of a product in the catalog; null when there is none. */
  productType(id: string): Promise<ItemCategory | null> {
    return this.catalog.productType(id);
  }

  /** The rules of the platform with their texts, for the alert engine. */
  async alertRules(): Promise<AlertRule[]> {
    return (await this.catalog.alertDefaults()).map((r) => ({
      type: r.type,
      group: r.group,
      severity: r.severity,
      dedupeHours: r.dedupeHours,
      params: r.params as Record<string, unknown>,
      // The table holds what the platform's experts entered, in this form.
      checklist: r.checklist as unknown as AdviceItem[],
      suggestions: r.suggestions as unknown as AdviceItem[],
    }));
  }

  /** What is known about the office of an upazila (FR-HLT-17); null when nobody has entered it. */
  async office(
    kind: OfficeKind,
    district: string,
    upazila: string,
  ): Promise<{ readonly phone: string | null; readonly address: string | null } | null> {
    const office = await this.catalog.office(kind, district, upazila);
    return office && { phone: office.phone, address: office.address };
  }

  async symptoms(filter?: SpeciesFilter): Promise<SymptomResponse[]> {
    const group = !filter ? undefined : isGroup(filter) ? filter : speciesGroupOf(filter);
    return (await this.catalog.symptoms(group)).map((s) => ({
      id: s.id,
      speciesGroup: s.group,
      code: s.code,
      nameBn: s.nameBn,
      nameEn: s.nameEn,
      imageUrl: s.imageUrl,
      severity: s.severity,
      notifiable: s.notifiable,
    }));
  }

  async mortalityCauses(): Promise<MortalityCauseResponse[]> {
    const rows = await this.catalog.mortalityCauses();
    return rows.map((c) => ({ id: c.id, code: c.code, nameBn: c.nameBn, nameEn: c.nameEn }));
  }

  async products(query: ProductsQuery): Promise<ProductResponse[]> {
    return (await this.catalog.products(query.q, query.type)).map((p) => ({
      id: p.id,
      type: p.type,
      name: p.name,
      generic: p.generic,
      withdrawalDays: p.withdrawalDays,
      withdrawalVerified: p.withdrawalVerified,
      restricted: p.restricted,
    }));
  }

  /** One product, for records that name it. */
  async product(id: string): Promise<{
    readonly type: ItemCategory;
    readonly name: string;
    readonly withdrawalDays: number | null;
    readonly withdrawalVerified: boolean;
  } | null> {
    const p = await this.catalog.product(id);
    if (!p) return null;
    const { type, name, withdrawalDays, withdrawalVerified } = p;
    return { type, name, withdrawalDays, withdrawalVerified };
  }

  async units(): Promise<UnitConversionResponse[]> {
    return (await this.catalog.units()).map((u) => ({
      fromUnit: u.fromUnit,
      toUnit: u.toUnit,
      factor: u.factor.toFixed(),
      region: u.region,
    }));
  }

  async alertDefaults(): Promise<AlertDefaultResponse[]> {
    return (await this.catalog.alertDefaults()).map((a) => ({
      type: a.type,
      speciesGroup: a.group,
      params: a.params as Record<string, unknown>,
      severity: a.severity,
      dedupeHours: a.dedupeHours,
    }));
  }
}

function templateView(t: BatchTemplate, v: BatchTemplateVersion): TemplateResponse {
  return {
    id: t.id,
    speciesId: t.speciesId,
    breedId: t.breedId,
    name: t.name,
    version: v.version,
    status: v.status,
    effectiveFrom: v.effectiveFrom?.toISOString().slice(0, 10) ?? null,
    source: v.source,
  };
}
