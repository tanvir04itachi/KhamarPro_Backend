import { Injectable, type OnModuleInit } from '@nestjs/common';

import { validateDto } from '../../../common/validation/validate-dto';
import { SyncRegistryService } from '../../sync';
import { CreateSupplierDto, UpdateSupplierDto } from '../dto/supplier.dto';
import { SuppliersRepository } from '../repositories/suppliers.repository';
import { SuppliersService, supplierView } from '../services/suppliers.service';

/** Suppliers in the sync, with the rules of SuppliersService. */
@Injectable()
export class SupplierSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly suppliers: SuppliersService,
    private readonly repository: SuppliersRepository,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'supplier',
      table: 'supplier',
      create: {
        capability: 'supplier.manage',
        returnsRow: false,
        assertParent: () => Promise.resolve(),
        save: (ctx, id, payload) =>
          this.suppliers.create(ctx, validateDto(CreateSupplierDto, { ...payload, id })),
      },
      edit: {
        capability: 'supplier.manage',
        fixed: ['id', 'version'],
        remarks: [],
        read: (ctx, id) => this.suppliers.get(ctx, id),
        write: (ctx, id, changes, version) =>
          this.suppliers.update(ctx, id, validateDto(UpdateSupplierDto, changes), version),
      },
    });
    this.registry.registerFeed({
      entity: 'supplier',
      capability: 'supplier.view',
      changes: async (tx, _ctx, range) =>
        (await this.repository.changes(tx, range)).map(({ seq, supplier }) => ({
          id: supplier.id,
          seq,
          version: supplier.version,
          row: supplierView(supplier),
        })),
    });
  }
}
