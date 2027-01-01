import { type PaymentMethod } from '@prisma/client';

import { type Formatter, type Text } from '../../../common/i18n/format';
import { documentNumber, type PrintDocument, type PrintFact } from '../../../integrations/pdf';
import { toDecimal } from '../../../shared/money';
import { type PaymentResponse } from '../dto/payment.dto';

export const METHOD_NAMES: Readonly<Record<PaymentMethod, Text>> = {
  CASH: { bn: 'নগদ টাকা', en: 'Cash' },
  BKASH: { bn: 'বিকাশ', en: 'bKash' },
  NAGAD: { bn: 'নগদ (মোবাইল)', en: 'Nagad' },
  BANK: { bn: 'ব্যাংক', en: 'Bank' },
  CARD: { bn: 'কার্ড', en: 'Card' },
  DEALER_OFFSET: { bn: 'ডিলারের হিসাবে সমন্বয়', en: 'Offset with the dealer' },
};

export const CANCELLED: Text = { bn: 'বাতিল', en: 'CANCELLED' };

type Payment = Omit<PaymentResponse, 'id' | 'farmId'> & { readonly id: string };

/** What was paid and what for (FR-SAL-06, FR-FIN-08; M-86, W-42). */
export function receiptOf(f: Formatter, from: PrintDocument['from'], p: Payment): PrintDocument {
  const received = p.direction === 'IN';
  const facts: PrintFact[] = [
    {
      label: f.text(received ? { bn: 'যার কাছ থেকে', en: 'Received from' } : { bn: 'যাকে', en: 'Paid to' }),
      value: p.partyName ?? '',
    },
    { label: f.text({ bn: 'টাকার পরিমাণ', en: 'Amount' }), value: f.money(p.amount) },
    { label: f.text({ bn: 'মাধ্যম', en: 'Method' }), value: f.text(METHOD_NAMES[p.method]) },
    ...(p.reference ? [{ label: f.text({ bn: 'রেফারেন্স', en: 'Reference' }), value: p.reference }] : []),
  ];
  const rows = p.allocations.map((a) => [
    a.saleId
      ? `${f.text({ bn: 'বিক্রয় মেমো', en: 'Sales memo' })} #${documentNumber(a.saleId)}`
      : a.purchaseId
        ? `${f.text({ bn: 'ক্রয়', en: 'Purchase' })} #${documentNumber(a.purchaseId)}`
        : f.text({ bn: 'আগের বাকি', en: 'Earlier balance' }),
    f.money(a.amount),
  ]);
  // A cancelled payment settles nothing, and is no advance either.
  if (!p.cancelledAt && !toDecimal(p.unallocated).isZero()) {
    rows.push([f.text({ bn: 'অগ্রিম', en: 'Advance' }), f.money(p.unallocated)]);
  }
  return {
    title: f.text(
      received
        ? { bn: 'টাকা প্রাপ্তির রশিদ', en: 'Payment receipt' }
        : { bn: 'টাকা পরিশোধের রশিদ', en: 'Payment voucher' },
    ),
    number: documentNumber(p.id),
    date: f.date(p.paidOn),
    from,
    stamp: p.cancelledAt ? f.text(CANCELLED) : null,
    facts,
    tables: rows.length
      ? [
          {
            columns: [
              { label: f.text({ bn: 'যে হিসাবে', en: 'For' }) },
              { label: f.text({ bn: 'টাকা', en: 'Amount' }), number: true },
            ],
            rows,
          },
        ]
      : [],
    signatures: [
      f.text({ bn: 'প্রদানকারীর সই', en: 'Paid by' }),
      f.text({ bn: 'গ্রহীতার সই', en: 'Received by' }),
    ],
  };
}
