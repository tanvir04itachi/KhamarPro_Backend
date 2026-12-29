import { Injectable, type OnModuleInit } from '@nestjs/common';

import { validateDto } from '../../../common/validation/validate-dto';
import { FarmDirectoryService } from '../../farms';
import { assertParentPlace, idIn, omit, SyncRegistryService } from '../../sync';
import { CreatePowerOutageDto, UpdatePowerOutageDto } from '../dto/power-outage.dto';
import { PowerOutagesService } from '../services/power-outages.service';

/** Power outages in the sync, with the rules of PowerOutagesService. */
@Injectable()
export class PowerOutageSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly outages: PowerOutagesService,
    private readonly farms: FarmDirectoryService,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'power_outage',
      table: 'power_outage',
      create: {
        capability: 'daily.create',
        returnsRow: false,
        assertParent: async (ctx, payload) =>
          assertParentPlace(ctx, 'farmId', await this.farms.farmPlace(ctx, idIn(payload, 'farmId'))),
        save: (ctx, id, payload) =>
          this.outages.create(
            ctx,
            idIn(payload, 'farmId'),
            validateDto(CreatePowerOutageDto, { ...omit(payload, ['farmId']), id }),
          ),
      },
      edit: {
        capability: 'daily.update_today',
        fixed: ['id', 'version', 'farmId'],
        remarks: ['clientEditedAt'],
        read: (ctx, id) => this.outages.get(ctx, id),
        write: (ctx, id, changes, version) =>
          this.outages.update(ctx, id, validateDto(UpdatePowerOutageDto, changes), version),
      },
    });
    this.registry.registerFeed({
      entity: 'power_outage',
      capability: 'daily.view',
      changes: (tx, ctx, range) => this.outages.changes(tx, ctx, range),
    });
  }
}
