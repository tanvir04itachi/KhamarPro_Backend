import { Injectable, type OnModuleInit } from '@nestjs/common';

import { assertCanSeePlace } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { SyncRegistryService } from '../../sync';
import { CreateFarmDto, UpdateFarmDto } from '../dto/farm.dto';
import { FarmsRepository } from '../repositories/farms.repository';
import { farmView, FarmsService } from '../services/farms.service';

/** Farms in the sync, with the rules of FarmsService. */
@Injectable()
export class FarmSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly farms: FarmsService,
    private readonly repository: FarmsRepository,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'farm',
      table: 'farm',
      create: {
        capability: 'farm.create',
        returnsRow: false,
        assertParent: () => Promise.resolve(),
        save: (ctx, id, payload) => this.farms.create(ctx, validateDto(CreateFarmDto, { ...payload, id })),
      },
      edit: {
        capability: 'farm.manage',
        fixed: ['id', 'version'],
        remarks: [],
        columns: { geo: ['geo_lat', 'geo_lng'] },
        read: (ctx, id) => {
          assertCanSeePlace(ctx.farmAccess, { farmId: id, unitId: null });
          return this.farms.get(ctx, id);
        },
        write: (ctx, id, changes, version) =>
          this.farms.update(ctx, id, validateDto(UpdateFarmDto, changes), version),
      },
      remove: { capability: 'farm.delete', save: (ctx, id) => this.farms.remove(ctx, id) },
    });
    this.registry.registerFeed({
      entity: 'farm',
      capability: 'farm.view',
      changes: async (tx, ctx, range) => {
        const ids = ctx.farmAccess.all ? null : [...ctx.farmAccess.farms.keys()];
        const rows = await this.repository.changes(tx, range, ids);
        return rows.map(({ seq, farm }) => ({
          id: farm.id,
          seq,
          version: farm.version,
          row: farm.deletedAt ? null : farmView(farm),
        }));
      },
    });
  }
}
