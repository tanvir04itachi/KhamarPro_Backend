import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { isUUID } from 'class-validator';

import { assertCanSeePlace } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService } from '../../farms';
import { SupplierDirectoryService } from '../../suppliers';
import { assertParentPlace, idIn, SyncRegistryService } from '../../sync';
import { onDevicesOf } from '../domain/batch-scope';
import { CreateBatchDto, UpdateBatchDto } from '../dto/batch.dto';
import { BatchesRepository } from '../repositories/batches.repository';
import { BatchDirectoryService } from '../services/batch-directory.service';
import { BatchKpiService, kpiView } from '../services/batch-kpi.service';
import { batchDetailView, BatchesService } from '../services/batches.service';

/** Batches and their figures in the sync. Closing and adjusting stay online (REST). */
@Injectable()
export class BatchSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly batches: BatchesService,
    private readonly directory: BatchDirectoryService,
    private readonly farms: FarmDirectoryService,
    private readonly suppliers: SupplierDirectoryService,
    private readonly repository: BatchesRepository,
    private readonly kpis: BatchKpiService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'batch',
      table: 'batch',
      create: {
        capability: 'batch.create',
        // The server gives the code and copies the template.
        returnsRow: true,
        assertParent: async (ctx, payload) => {
          const unitId = idIn(payload, 'unitId');
          const place = await this.farms.unitPlace(ctx, unitId);
          assertParentPlace(ctx, 'unitId', place && { ...place, unitId });
          const supplierId = payload['sourceSupplierId'];
          // A value that is no id is refused with the other fields.
          if (typeof supplierId === 'string' && isUUID(supplierId)) {
            await this.suppliers.assertArrived(ctx, supplierId, 'sourceSupplierId');
          }
        },
        save: (ctx, id, payload) => this.batches.create(ctx, validateDto(CreateBatchDto, { ...payload, id })),
      },
      edit: {
        capability: 'batch.update',
        fixed: [
          ...['id', 'version', 'farmId', 'unitId', 'speciesId', 'templateId'],
          ...['fundingType', 'dealerLinkId', 'cultureMode'],
        ],
        remarks: ['reason'],
        read: async (ctx, id) => {
          assertCanSeePlace(ctx.farmAccess, await this.directory.placeOfBatch(ctx, id));
          return this.batches.get(ctx, id);
        },
        write: (ctx, id, changes, version) =>
          this.batches.update(ctx, id, validateDto(UpdateBatchDto, changes), version),
      },
    });
    this.registry.registerFeed({
      entity: 'batch',
      capability: 'batch.view',
      changes: async (tx, ctx, range) => {
        const rows = await this.repository.changes(tx, range, onDevicesOf(ctx, this.clock.now()));
        const live = rows.flatMap((r) => (r.batch.deletedAt ? [] : [r.batch]));
        const kpis = await this.kpis.forBatches(tx, range.tenantId, live);
        return rows.map(({ seq, batch }) => {
          const figures = kpis.get(batch.id);
          return {
            id: batch.id,
            seq,
            version: batch.version,
            row: figures ? batchDetailView(batch, figures) : null,
          };
        });
      },
    });
    this.registry.registerFeed({
      entity: 'batch_kpi',
      capability: 'batch.view',
      changes: async (tx, ctx, range) => {
        const rows = await this.repository.kpiChanges(tx, range, onDevicesOf(ctx, this.clock.now()));
        const kpis = await this.kpis.forBatches(
          tx,
          range.tenantId,
          rows.map((r) => r.batch),
        );
        return rows.map(({ seq, version, batch }) => {
          const view = kpiView(kpis.get(batch.id) ?? this.kpis.compute(batch, undefined));
          return { id: batch.id, seq, version, row: Object.assign(view, { batchId: batch.id }) };
        });
      },
    });
  }
}
