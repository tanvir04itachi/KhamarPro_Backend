import { Injectable } from '@nestjs/common';
import {
  type AlertRuleDefault,
  type ItemCategory,
  type MortalityCause,
  type Prisma,
  type Product,
  type SpeciesCategory,
  type SpeciesGroup,
  type Symptom,
  type UnitConversion,
} from '@prisma/client';

import { PrismaService } from '../../../infrastructure/prisma';

/** Templates that are in use, with the version new batches copy. */
const IN_USE = { active: { isNot: null } } satisfies Prisma.BatchTemplateWhereInput;

type SpeciesRow = Prisma.SpeciesGetPayload<{ include: { breeds: true } }>;
type TemplateRow = Prisma.BatchTemplateGetPayload<{ include: { active: true } }>;

/** Catalog tables have no tenant and no private rows, so reads need no RLS context. */
@Injectable()
export class CatalogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async version(): Promise<string> {
    const row = await this.prisma.systemSetting.findUniqueOrThrow({ where: { key: 'catalog_version' } });
    if (typeof row.value !== 'string') throw new Error('catalog_version is not a string');
    return row.value;
  }

  species(where: { group?: SpeciesGroup; category?: SpeciesCategory }): Promise<SpeciesRow[]> {
    return this.prisma.species.findMany({
      where,
      include: { breeds: { orderBy: { name: 'asc' } } },
      orderBy: { id: 'asc' },
    });
  }

  speciesWithBreeds(id: string): Promise<SpeciesRow | null> {
    return this.prisma.species.findUnique({ where: { id }, include: { breeds: true } });
  }

  templates(speciesId?: string, breedId?: string): Promise<TemplateRow[]> {
    return this.prisma.batchTemplate.findMany({
      where: {
        ...IN_USE,
        ...(speciesId ? { speciesId } : {}),
        ...(breedId
          ? { OR: [{ breedId }, { breedId: null, species: { breeds: { some: { id: breedId } } } }] }
          : {}),
      },
      include: { active: true },
      orderBy: [{ breedId: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }, { id: 'asc' }],
    });
  }

  template(id: string): Promise<TemplateRow | null> {
    return this.prisma.batchTemplate.findFirst({ where: { id, ...IN_USE }, include: { active: true } });
  }

  symptoms(group?: SpeciesGroup): Promise<Symptom[]> {
    return this.prisma.symptom.findMany({ where: group ? { group } : {}, orderBy: { id: 'asc' } });
  }

  mortalityCauses(): Promise<MortalityCause[]> {
    return this.prisma.mortalityCause.findMany({ orderBy: { id: 'asc' } });
  }

  products(q?: string, type?: ItemCategory): Promise<Product[]> {
    // LIKE wildcards in the search text are ordinary characters.
    const contains = q?.replace(/[\\%_]/g, '\\$&');
    return this.prisma.product.findMany({
      where: {
        ...(type ? { type } : {}),
        ...(contains
          ? {
              OR: [
                { name: { contains, mode: 'insensitive' } },
                { generic: { contains, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  product(id: string): Promise<Product | null> {
    return this.prisma.product.findUnique({ where: { id } });
  }

  async productType(id: string): Promise<ItemCategory | null> {
    const product = await this.prisma.product.findUnique({ where: { id }, select: { type: true } });
    return product?.type ?? null;
  }

  units(): Promise<UnitConversion[]> {
    return this.prisma.unitConversion.findMany({ orderBy: { id: 'asc' } });
  }

  alertDefaults(): Promise<AlertRuleDefault[]> {
    return this.prisma.alertRuleDefault.findMany({ orderBy: { id: 'asc' } });
  }
}
