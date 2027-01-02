import { creditMarkup, creditMarkupPct, owedBy } from '../../../shared/calculations';
import { toFixedString } from '../../../shared/money';
import { lineTotal } from '../domain/ledger.rules';
import { type AccountSummaryResponse, type LedgerEntryResponse } from '../dto/ledger.dto';
import { type AccountTotals, type EntryRow } from '../repositories/dealer-ledger.repository';

/** The same for both sides (FR-DLR-03). */
export const entryView = (e: EntryRow): LedgerEntryResponse => ({
  id: e.id,
  linkId: e.linkId,
  ...e.data,
  balanceEffect: e.balanceEffect,
  lines: e.data.lines.map((l) => ({ ...l, lineTotal: lineTotal(l) })),
  buyback: e.data.buyback && { ...e.data.buyback, farmWeightKg: e.farmWeightKg },
  recordedBy: e.createdByTenantId === e.dealerTenantId ? 'DEALER' : 'FARMER',
  reversalOfId: e.reversalOfId,
  reversedById: e.reversedById,
  replacesEntryId: e.replacesId,
  disputeStatus: e.disputeStatus,
  disputes: e.disputes.map((d) => ({
    id: d.id,
    note: d.note,
    raisedAt: d.raisedAt.toISOString(),
    resolution: d.resolution,
    resolutionNote: d.resolutionNote,
    resolvedAt: d.resolvedAt?.toISOString() ?? null,
  })),
  version: e.version,
  createdAt: e.createdAt.toISOString(),
});

export function accountView(t: AccountTotals): AccountSummaryResponse {
  const goods = [{ qty: 1, creditPrice: t.onCredit, cashPrice: t.inCash }];
  const pct = creditMarkupPct(goods);
  return {
    balance: t.balance,
    owedBy: owedBy(t.balance),
    creditMarkup: toFixedString(creditMarkup(goods), 2),
    creditMarkupPct: pct && toFixedString(pct, 2),
    openDisputes: t.openDisputes,
  };
}
