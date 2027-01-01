import { type ExpenseCategory } from '@prisma/client';

import { type Formatter, type Text } from '../../../common/i18n/format';
import { type PrintDocument, type PrintFact } from '../../../integrations/pdf';
import { toDecimal } from '../../../shared/money';
import { ALLOCATED_OVERHEAD } from '../domain/profit';
import { type BatchProfitResponse } from '../dto/profit.dto';
import { CATEGORY_NAMES } from './category-names';

/** Costs, sales and profit of a batch (FR-FIN-03; W-45). */
export function profitPageOf(
  f: Formatter,
  from: PrintDocument['from'],
  p: BatchProfitResponse,
): PrintDocument {
  const money = (label: Text, value: string | null): PrintFact[] =>
    value === null ? [] : [{ label: f.text(label), value: f.money(value) }];
  const categories = Object.entries(p.costs).filter(
    ([category, amount]) => category !== ALLOCATED_OVERHEAD || (p.mode === 'FULL' && !isZero(amount)),
  );
  const notes = [
    ...(p.estimated
      ? [
          f.text({
            bn: 'ব্যাচ এখনও চলছে। কেজি ও প্রতিটির খরচ আনুমানিক, পরে বদলাবে।',
            en: 'The batch is still running. Costs per kg and per animal are estimates and will change.',
          }),
        ]
      : []),
    ...(p.mode === 'DIRECT'
      ? [f.text({ bn: 'যৌথ খরচের ভাগ ধরা হয়নি।', en: 'Without the share of common costs.' })]
      : []),
    ...(p.dealerCreditMarkup
      ? [
          f.text({
            bn: `খরচের মধ্যে বাকিতে কেনার বাড়তি দাম: ${f.money(p.dealerCreditMarkup.amount)}`,
            en: `Of the costs, paid more because of credit: ${f.money(p.dealerCreditMarkup.amount)}`,
          }),
        ]
      : []),
    ...(p.sinceClosing && !isZero(p.sinceClosing.change)
      ? [
          f.text({
            bn: `ব্যাচ বন্ধ করার পর খরচ বদলেছে: ${f.money(p.sinceClosing.change)}`,
            en: `Change of the costs after the batch was closed: ${f.money(p.sinceClosing.change)}`,
          }),
        ]
      : []),
  ];
  return {
    title: f.text({ bn: 'ব্যাচের লাভ-ক্ষতি', en: 'Profit and loss of a batch' }),
    date: f.date(p.asOf),
    from,
    facts: [
      {
        label: f.text({ bn: 'ব্যাচ', en: 'Batch' }),
        value: p.batchName ? `${p.batchName} (${p.batchCode})` : p.batchCode,
      },
      {
        label: f.text({ bn: 'অবস্থা', en: 'Status' }),
        value: f.text(p.estimated ? { bn: 'চলমান', en: 'Running' } : { bn: 'বন্ধ', en: 'Closed' }),
      },
      {
        label: f.text({ bn: 'বিক্রি', en: 'Sold' }),
        value: `${f.number(p.unitsSold)} ${f.text({ bn: 'টি', en: 'animals' })}, ${f.kg(p.liveWeightSoldKg)}`,
      },
    ],
    tables: [
      {
        columns: [
          { label: f.text({ bn: 'খরচের খাত', en: 'Costs' }) },
          { label: f.text({ bn: 'টাকা', en: 'Amount' }), number: true },
        ],
        rows: categories.map(([category, amount]) => [
          f.text(
            category === ALLOCATED_OVERHEAD
              ? { bn: 'যৌথ খরচের ভাগ', en: 'Share of common costs' }
              : CATEGORY_NAMES[category as ExpenseCategory],
          ),
          f.money(amount),
        ]),
      },
    ],
    totals: [
      ...money({ bn: 'মোট বিক্রি', en: 'Sales' }, p.revenue),
      ...money({ bn: 'মোট খরচ', en: 'Costs' }, p.totalCost),
      {
        label: f.text(
          toDecimal(p.profit).isNegative() ? { bn: 'ক্ষতি', en: 'Loss' } : { bn: 'লাভ', en: 'Profit' },
        ),
        value: f.money(p.profit),
        strong: true,
      },
      ...money({ bn: 'প্রতি কেজির খরচ', en: 'Cost per kg' }, p.costPerKg),
      ...money({ bn: 'প্রতিটির খরচ', en: 'Cost per animal' }, p.costPerBird),
      ...money({ bn: 'সমান-সমান দর (প্রতি কেজি)', en: 'Break-even price per kg' }, p.breakEvenPricePerKg),
      ...(p.projection
        ? money(
            {
              bn: `আজ ${f.money(p.projection.pricePerKg)} দরে সব বিক্রি হলে লাভ`,
              en: `Profit if all were sold today at ${f.money(p.projection.pricePerKg)}`,
            },
            p.projection.profit,
          )
        : []),
    ],
    notes,
  };
}

const isZero = (amount: string): boolean => toDecimal(amount).isZero();
