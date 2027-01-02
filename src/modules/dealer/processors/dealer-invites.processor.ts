import { Injectable, type OnModuleInit } from '@nestjs/common';

import { JobRegistry } from '../../../infrastructure/queue';
import { DealerLinksService } from '../services/dealer-links.service';

/** `dealer-invites`: a farm signed up with a number that dealers may have invited before. */
@Injectable()
export class DealerInvitesProcessor implements OnModuleInit {
  constructor(
    private readonly jobs: JobRegistry,
    private readonly links: DealerLinksService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('dealer-invites', ({ tenantId }) => this.links.signedUp(tenantId));
  }
}
