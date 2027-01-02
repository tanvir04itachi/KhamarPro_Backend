import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';

/** What a farm decided about a partner. */
export interface ConsentDecision {
  readonly farmerTenantId: string;
  readonly partnerTenantId: string;
  readonly outcome: 'ACCEPTED' | 'DECLINED' | 'REVOKED';
  readonly at: Date;
}

/** What another module does with it, in the transaction and the context of the farm. */
export type ConsentListener = (tx: TxClient, decision: ConsentDecision) => Promise<void>;

/** The modules of the partners register here, so that consents does not know them. */
@Injectable()
export class ConsentLifecycleService {
  private readonly listeners: ConsentListener[] = [];

  register(listener: ConsentListener): void {
    this.listeners.push(listener);
  }

  async decided(tx: TxClient, decision: ConsentDecision): Promise<void> {
    for (const listener of this.listeners) await listener(tx, decision);
  }
}
