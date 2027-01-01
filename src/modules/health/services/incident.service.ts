import { Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { type Formatter } from '../../../common/i18n/format';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { type PrintDocument } from '../../../integrations/pdf';
import { DomainError } from '../../../shared/errors/domain-error';
import { BatchLedgerService } from '../../batches';
import { CatalogService } from '../../catalog';
import { FarmDirectoryService } from '../../farms';
import { incidentOf } from '../documents/incident.document';
import { HealthEventsRepository } from '../repositories/health-events.repository';
import { HealthEventsService } from './health-events.service';

/** What the office needs to know about a suspected notifiable disease (FR-HLT-17). */
@Injectable()
export class IncidentService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly health: HealthEventsService,
    private readonly events: HealthEventsRepository,
    private readonly ledger: BatchLedgerService,
    private readonly farms: FarmDirectoryService,
    private readonly catalog: CatalogService,
  ) {}

  async summary(ctx: RequestContext, eventId: string, f: Formatter): Promise<PrintDocument> {
    const event = await this.health.get(ctx, eventId);
    const { tenantId } = ctx;
    const office = event.notifiable?.office;
    if (!office || !tenantId) throw new DomainError('NOT_FOUND');
    const seen = (await this.catalog.symptoms()).filter((s) => event.symptomIds.includes(s.id));
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.ledger.find(tx, tenantId, event.batchId);
      const place = await this.events.incidentPlace(tx, tenantId, event.batchId);
      if (!place) throw new DomainError('NOT_FOUND');
      return incidentOf(
        f,
        await this.farms.letterhead(tx, tenantId, batch.farmId, f),
        event,
        office,
        batch,
        place,
        seen.map((s) => ({ bn: s.nameBn, en: s.nameEn })),
        await this.ledger.figures(tx, tenantId, batch),
      );
    });
  }
}
