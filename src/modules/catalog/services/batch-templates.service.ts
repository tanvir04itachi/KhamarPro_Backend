import { Injectable } from '@nestjs/common';
import { type Species, type TemplateStatus } from '@prisma/client';

import { DomainError } from '../../../shared/errors/domain-error';
import { type CurvePoint, type FeedPhase, type ScheduleItem } from '../dto/catalog.dto';
import { CatalogRepository } from '../repositories/catalog.repository';

/** A template version as a batch keeps it (INV-10): later template changes never reach the batch. */
export interface TemplateSnapshot {
  readonly templateId: string;
  readonly name: string;
  readonly version: number;
  readonly status: TemplateStatus;
  readonly source: string;
  readonly curves: readonly CurvePoint[];
  readonly schedule: readonly ScheduleItem[];
  readonly thresholds: Readonly<Record<string, unknown>>;
  readonly feedPhases: readonly FeedPhase[];
}

export interface BatchCatalogEntry {
  readonly species: Species;
  /** Null when the species has no template in use. */
  readonly template: { readonly versionId: string; readonly snapshot: TemplateSnapshot } | null;
}

/** The catalog side of a new batch (FR-BAT-01, FR-BAT-10). */
@Injectable()
export class BatchTemplatesService {
  constructor(private readonly catalog: CatalogRepository) {}

  /** Checks species, breed and template together; without `templateId` the breed's own template wins. */
  async forNewBatch(choice: {
    readonly speciesId: string;
    readonly breedId: string | null;
    readonly templateId: string | undefined;
  }): Promise<BatchCatalogEntry> {
    const { speciesId, breedId, templateId } = choice;
    const species = await this.catalog.speciesWithBreeds(speciesId);
    if (!species) throw new DomainError('VALIDATION_FAILED', [{ field: 'speciesId', issue: 'notFound' }]);
    if (breedId !== null && !species.breeds.some((b) => b.id === breedId)) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'breedId', issue: 'notOfSpecies' }]);
    }
    // Breed templates come before the ones for every breed.
    const usable = (await this.catalog.templates(speciesId)).filter(
      (t) => t.breedId === null || t.breedId === breedId,
    );
    const chosen = templateId === undefined ? usable[0] : usable.find((t) => t.id === templateId);
    if (templateId !== undefined && !chosen) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'templateId', issue: 'notForBreed' }]);
    }
    const v = chosen?.active;
    if (!chosen || !v) return { species, template: null };
    return {
      species,
      template: {
        versionId: v.id,
        snapshot: {
          templateId: chosen.id,
          name: chosen.name,
          version: v.version,
          status: v.status,
          source: v.source,
          // The shapes are the ones the admin editor and the seed write (see CatalogService.template).
          curves: v.curves as unknown as CurvePoint[],
          schedule: v.schedule as unknown as ScheduleItem[],
          thresholds: v.thresholds as Record<string, unknown>,
          feedPhases: v.feedPhases as unknown as FeedPhase[],
        },
      },
    };
  }
}
