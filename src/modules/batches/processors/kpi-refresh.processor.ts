import { Injectable, type OnModuleInit } from '@nestjs/common';

import { JobRegistry } from '../../../infrastructure/queue';
import { BatchKpiService } from '../services/batch-kpi.service';

/** `kpi-refresh`: brings the stored figures of one batch up to date. */
@Injectable()
export class KpiRefreshProcessor implements OnModuleInit {
  constructor(
    private readonly jobs: JobRegistry,
    private readonly kpis: BatchKpiService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('kpi-refresh', ({ tenantId, batchId }) => this.kpis.refreshStored(tenantId, batchId));
  }
}
