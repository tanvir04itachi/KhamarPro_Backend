import { Injectable, type OnModuleInit } from '@nestjs/common';

import { assertCanSeePlace, type RequestContext, unitLimit } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { DomainError } from '../../../shared/errors/domain-error';
import { assertParentPlace, idIn, omit, type Payload, SyncRegistryService } from '../../sync';
import { ChangeUnitStatusDto, CreateUnitDto, type UnitResponse, UpdateUnitDto } from '../dto/unit.dto';
import { UnitsRepository } from '../repositories/units.repository';
import { FarmDirectoryService } from '../services/farm-directory.service';
import { unitView, UnitsService } from '../services/units.service';

/** Sheds, ponds and ghers in the sync. The status changes with the ACTION `CHANGE_STATUS`. */
@Injectable()
export class UnitSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly units: UnitsService,
    private readonly directory: FarmDirectoryService,
    private readonly repository: UnitsRepository,
  ) {}

  onModuleInit(): void {
    const capability = 'farm.manage' as const;
    this.registry.registerHandler({
      entity: 'unit',
      table: 'unit',
      create: {
        capability,
        returnsRow: false,
        assertParent: async (ctx, payload) =>
          assertParentPlace(ctx, 'farmId', await this.directory.farmPlace(ctx, idIn(payload, 'farmId'))),
        save: (ctx, id, payload) =>
          this.units.create(
            ctx,
            idIn(payload, 'farmId'),
            validateDto(CreateUnitDto, { ...omit(payload, ['farmId']), id }),
          ),
      },
      edit: {
        capability,
        fixed: ['id', 'version', 'farmId'],
        remarks: [],
        columns: { area: ['area_value', 'area_unit'] },
        read: async (ctx, id) => {
          await this.assertVisible(ctx, id);
          return this.units.get(ctx, id);
        },
        write: (ctx, id, changes, version) =>
          this.units.update(ctx, id, validateDto(UpdateUnitDto, changes), version),
      },
      assertVisible: (ctx, id) => this.assertVisible(ctx, id),
      action: { capability, save: (ctx, id, payload) => this.changeStatus(ctx, id, payload) },
    });
    this.registry.registerFeed({
      entity: 'unit',
      capability: 'farm.view',
      changes: async (tx, ctx, range) => {
        const { farmAccess: access } = ctx;
        const places = access.all
          ? null
          : [...access.farms.keys()].map((farmId) => {
              const units = unitLimit(access, farmId);
              return { farmId, units: units && [...units] };
            });
        const rows = await this.repository.changes(tx, range, places);
        return rows.map(({ seq, unit }) => ({
          id: unit.id,
          seq,
          version: unit.version,
          row: unit.deletedAt ? null : unitView(unit),
        }));
      },
    });
  }

  private changeStatus(ctx: RequestContext, id: string, payload: Payload): Promise<UnitResponse> {
    if (payload['action'] !== 'CHANGE_STATUS') {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'action', issue: 'notSupported' }]);
    }
    return this.units.changeStatus(ctx, id, validateDto(ChangeUnitStatusDto, omit(payload, ['action'])));
  }

  private async assertVisible(ctx: RequestContext, id: string): Promise<void> {
    const farmId = await this.directory.farmOfUnit(ctx, id);
    assertCanSeePlace(ctx.farmAccess, farmId === null ? null : { farmId, unitId: id });
  }
}
