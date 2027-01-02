import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, toDecimal } from '../../../shared/money';
import { type BuybackDetails } from '../domain/ledger.rules';
import { DealerLedgerRepository } from '../repositories/dealer-ledger.repository';
import { DealerLinksRepository } from '../repositories/dealer-links.repository';
import { buybackChoice } from './buyback-choice';
import { DealerLedgerService } from './dealer-ledger.service';

/** A sale of the farm to its dealer. */
export interface FarmBuyback {
  readonly farmerTenantId: string;
  readonly linkId: string;
  readonly batchId: string;
  readonly saleDate: string;
  readonly netAmount: string;
  readonly details: BuybackDetails;
  /** The line of the dealer about these animals; null: there is none; undefined: not asked yet. */
  readonly dealerEntryId: string | null | undefined;
  readonly userId: string;
  readonly now: Date;
}

const refused = (field: string, issue: string): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue }]);

/** Animals sold back to the dealer: their price takes off the credit (FR-SAL-13). For the sales module. */
@Injectable()
export class BuybackService {
  constructor(
    private readonly links: DealerLinksRepository,
    private readonly ledger: DealerLedgerRepository,
    private readonly lines: DealerLedgerService,
  ) {}

  /** The line of the account behind the sale: the one the dealer wrote, or a new one of the farm. */
  async record(tx: TxClient, sale: FarmBuyback): Promise<string> {
    const { farmerTenantId, linkId, batchId, saleDate: entryDate, netAmount: amount, now } = sale;
    await this.links.lockAccount(tx, linkId);
    const link = await this.links.find(tx, farmerTenantId, linkId);
    if (link?.farmerTenantId !== farmerTenantId) throw refused('dealerLinkId', 'notFound');
    if (!link.linkedAt) throw refused('dealerLinkId', 'notLinked');
    if (!toDecimal(amount).greaterThan(0)) throw refused('deductions', 'nothingLeft');
    const { dealerTenantId } = link;
    const entry = await buybackChoice('dealerEntryId', sale.dealerEntryId, {
      candidates: () =>
        this.ledger.unmatchedBuybacks(tx, { linkId, writtenBy: dealerTenantId, entryDate, batchId }),
      find: (id) => this.ledger.find(tx, farmerTenantId, id),
      fits: (e) =>
        e.linkId === linkId &&
        e.createdByTenantId === dealerTenantId &&
        (e.data.batchId === null || e.data.batchId === batchId),
    });
    if (entry) {
      if (await this.ledger.hasLiveSale(tx, entry.id)) throw refused('dealerEntryId', 'hasSale');
      // The account says what was paid. Who does not agree disputes the line.
      if (!toDecimal(entry.data.amount).equals(toDecimal(amount))) {
        throw refused('dealerEntryId', 'otherAmount');
      }
      return entry.id;
    }
    const id = uuid7(now.getTime());
    const data = {
      type: 'BUYBACK',
      entryDate,
      batchId,
      amount,
      note: null,
      repayment: null,
      dueDate: null,
      lines: [],
      buyback: sale.details,
    } as const;
    const by = { createdBy: sale.userId, createdByTenantId: farmerTenantId, createdAt: now };
    await this.ledger.create(tx, { id, linkId, dealerTenantId, farmerTenantId, data, ...by }, []);
    return id;
  }

  /** The sale was cancelled. A line of the dealer stays: the farm disputes it if it is wrong. */
  async saleCancelled(
    tx: TxClient,
    of: {
      readonly farmerTenantId: string;
      readonly entryId: string;
      readonly reason: string;
      readonly userId: string;
      readonly now: Date;
    },
  ): Promise<void> {
    const { farmerTenantId, entryId, reason: note, userId: createdBy, now } = of;
    const entry = await this.lines.locked(tx, farmerTenantId, entryId);
    if (entry.createdByTenantId !== farmerTenantId || entry.reversedById) return;
    const entryDate = dhakaDate(now).toString();
    await this.lines.takeBack(
      tx,
      entry,
      { createdBy, createdByTenantId: farmerTenantId, note, entryDate },
      now,
    );
  }
}
