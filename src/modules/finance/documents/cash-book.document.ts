import { type Formatter, type Text } from '../../../common/i18n/format';
import { type PrintDocument } from '../../../integrations/pdf';
import { toDecimal, toFixedString } from '../../../shared/money';
import { METHOD_NAMES } from '../../payments';
import { type CASH_LINES } from '../domain/cash-book';
import { type CashBookResponse, type CashLineResponse } from '../dto/cash-book.dto';
import { CATEGORY_NAMES } from './category-names';

const LINES: Readonly<Record<(typeof CASH_LINES)[number], Text>> = {
  BUYER_PAYMENT: { bn: 'বিক্রি জমা', en: 'from a sale' },
  SUPPLIER_PAYMENT: { bn: 'সরবরাহকারীকে পরিশোধ', en: 'to a supplier' },
  EXPENSE: { bn: 'খরচ', en: 'expense' },
  PLACEMENT: { bn: 'ব্যাচ শুরু', en: 'start of a batch' },
  FUEL: { bn: 'জেনারেটর', en: 'generator' },
};

/** Money in and out with the balance (FR-FIN-06; W-46). */
export function cashBookPageOf(
  f: Formatter,
  from: PrintDocument['from'],
  book: CashBookResponse,
): PrintDocument {
  const column = (label: Text) => ({ label: f.text(label), number: true });
  const oneDay = book.from === book.to;
  return {
    title: f.text({ bn: 'ক্যাশ বুক', en: 'Cash book' }),
    date: oneDay ? f.date(book.to) : `${f.date(book.from)} – ${f.date(book.to)}`,
    from,
    facts: [
      {
        label: f.text({ bn: 'হিসাব', en: 'Account' }),
        value: f.text(book.method ? METHOD_NAMES[book.method] : { bn: 'সব', en: 'All' }),
      },
      { label: f.text({ bn: 'শুরুর জের', en: 'Opening balance' }), value: f.money(book.opening) },
    ],
    tables: book.lines.length
      ? [
          {
            columns: [
              { label: f.text({ bn: 'তারিখ', en: 'Date' }) },
              { label: f.text({ bn: 'বিবরণ', en: 'Description' }) },
              { label: f.text({ bn: 'হিসাব', en: 'Account' }) },
              column({ bn: 'জমা', en: 'In' }),
              column({ bn: 'খরচ', en: 'Out' }),
              column({ bn: 'জের', en: 'Balance' }),
            ],
            rows: book.lines.map((line) => {
              const amount = toDecimal(line.amount);
              const out = amount.isNegative();
              return [
                f.date(line.date),
                described(f, line),
                f.text(METHOD_NAMES[line.method]),
                out ? '' : f.number(line.amount, 2),
                out ? f.number(toFixedString(amount.negated(), 2), 2) : '',
                f.number(line.balanceAfter, 2),
              ];
            }),
          },
        ]
      : [],
    totals: [
      { label: f.text({ bn: 'মোট জমা', en: 'Money in' }), value: f.money(book.received) },
      { label: f.text({ bn: 'মোট খরচ', en: 'Money out' }), value: f.money(book.spent) },
      { label: f.text({ bn: 'শেষ জের', en: 'Closing balance' }), value: f.money(book.closing), strong: true },
    ],
    notes: book.lines.length
      ? []
      : [f.text({ bn: 'এই সময়ে কোনো লেনদেন নেই।', en: 'No money moved in this time.' })],
  };
}

/** "করিম আড়ত — বিক্রি জমা, BR-2612-01" */
function described(f: Formatter, line: CashLineResponse): string {
  const what = f.text(LINES[line.type]);
  const who = line.party ?? (line.category && f.text(CATEGORY_NAMES[line.category]));
  return [who ? `${who} — ${what}` : what, line.batchCode, line.reference].filter(Boolean).join(', ');
}
