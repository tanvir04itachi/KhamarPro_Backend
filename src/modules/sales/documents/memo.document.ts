import { type DeductionType, type PricingUnit, type ProductType } from '@prisma/client';

import { type Formatter, type Text } from '../../../common/i18n/format';
import { documentNumber, type PrintDocument, type PrintFact } from '../../../integrations/pdf';
import { KG_PER_MAUND } from '../../../shared/calculations';
import { toDecimal, toFixedString } from '../../../shared/money';
import { CANCELLED } from '../../payments';
import { type SaleResponse } from '../dto/sale.dto';
import { type MemoDetails } from '../repositories/sales.repository';

const PRODUCTS: Readonly<Record<ProductType, Text>> = {
  LIVE_BIRD: { bn: 'জীবন্ত মুরগি', en: 'Live birds' },
  LIVE_FISH: { bn: 'জীবন্ত মাছ', en: 'Live fish' },
  EGG: { bn: 'ডিম', en: 'Eggs' },
  SPENT_HEN: { bn: 'বাতিল লেয়ার মুরগি', en: 'Spent hens' },
  LITTER: { bn: 'লিটার', en: 'Litter' },
  FEED_BAG: { bn: 'খালি ফিডের বস্তা', en: 'Empty feed bags' },
  OTHER: { bn: 'অন্যান্য', en: 'Other' },
};
const OF_SPECIES: readonly ProductType[] = ['LIVE_BIRD', 'LIVE_FISH'];

const PER: Readonly<Record<PricingUnit, Text>> = {
  PER_KG: { bn: 'কেজি', en: 'kg' },
  PER_PIECE: { bn: 'টি', en: 'piece' },
  PER_DOZEN: { bn: 'ডজন', en: 'dozen' },
  PER_HUNDRED: { bn: 'শ', en: 'hundred' },
  PER_MAUND: { bn: 'মণ', en: 'maund' },
};

const DEDUCTIONS: Readonly<Record<DeductionType, Text>> = {
  SHRINKAGE: { bn: 'ওজন ঘাটতি', en: 'Shrinkage' },
  COMMISSION: { bn: 'কমিশন', en: 'Commission' },
  TOLL: { bn: 'টোল', en: 'Toll' },
  TRANSPORT: { bn: 'পরিবহন', en: 'Transport' },
  OTHER: { bn: 'অন্যান্য কর্তন', en: 'Other deduction' },
};

type Sale = Pick<
  SaleResponse,
  | 'id'
  | 'buyerName'
  | 'saleDate'
  | 'productType'
  | 'qtyUnits'
  | 'farmWeightKg'
  | 'buyerWeightKg'
  | 'settlementWeightKg'
  | 'pricingUnit'
  | 'unitPrice'
  | 'grossAmount'
  | 'deductions'
  | 'netAmount'
  | 'paid'
  | 'due'
  | 'vehicleNo'
  | 'cancelledAt'
>;

/** The sales memo (FR-SAL-05; M-84, W-40). Paid and due are those of `today`. */
export function memoOf(
  f: Formatter,
  from: PrintDocument['from'],
  sale: Sale,
  details: MemoDetails,
  today: string,
): PrintDocument {
  const fact = (label: Text, value: string | null): PrintFact[] =>
    value ? [{ label: f.text(label), value }] : [];
  const weight = (kg: string | null): string | null => (kg === null ? null : f.kg(kg));
  const cancelled = sale.cancelledAt !== null;
  return {
    title: f.text({ bn: 'বিক্রয় মেমো', en: 'Sales memo' }),
    number: documentNumber(sale.id),
    date: f.date(sale.saleDate),
    from,
    stamp: cancelled ? f.text(CANCELLED) : null,
    facts: [
      ...fact({ bn: 'ক্রেতা', en: 'Buyer' }, sale.buyerName),
      ...fact({ bn: 'মোবাইল', en: 'Mobile' }, details.mobile && f.mobile(details.mobile)),
      ...fact({ bn: 'ঠিকানা', en: 'Address' }, details.address),
      ...fact({ bn: 'ব্যাচ', en: 'Batch' }, details.batchCode),
      ...fact({ bn: 'গাড়ির নম্বর', en: 'Vehicle' }, sale.vehicleNo),
      ...fact({ bn: 'খামারের ওজন', en: 'Weight at the farm' }, weight(sale.farmWeightKg)),
      ...fact({ bn: 'ক্রেতার ওজন', en: 'Weight of the buyer' }, weight(sale.buyerWeightKg)),
    ],
    tables: [
      {
        columns: [
          { label: f.text({ bn: 'বিবরণ', en: 'Description' }) },
          { label: f.text({ bn: 'সংখ্যা', en: 'Number' }), number: true },
          { label: f.text({ bn: 'ওজন', en: 'Weight' }), number: true },
          { label: f.text({ bn: 'দর', en: 'Price' }), number: true },
          { label: f.text({ bn: 'টাকা', en: 'Amount' }), number: true },
        ],
        rows: [
          [
            f.text(PRODUCTS[sale.productType]) +
              (OF_SPECIES.includes(sale.productType) ? ` (${f.text(details.species)})` : ''),
            sale.qtyUnits === null ? '' : f.number(sale.qtyUnits),
            weightOf(f, sale),
            `${f.money(sale.unitPrice)} / ${f.text(PER[sale.pricingUnit])}`,
            f.money(sale.grossAmount),
          ],
        ],
      },
    ],
    totals: [
      { label: f.text({ bn: 'মোট', en: 'Total' }), value: f.money(sale.grossAmount) },
      ...sale.deductions.map((d) => ({
        label: f.text(DEDUCTIONS[d.type]),
        value: f.money(toFixedString(toDecimal(d.amount).negated(), 2)),
      })),
      { label: f.text({ bn: 'নিট টাকা', en: 'Net amount' }), value: f.money(sale.netAmount), strong: true },
      // Nothing is owed for a cancelled sale.
      ...(cancelled
        ? []
        : [
            { label: f.text({ bn: 'জমা', en: 'Paid' }), value: f.money(sale.paid) },
            { label: f.text({ bn: 'বাকি', en: 'Due' }), value: f.money(sale.due), strong: true },
          ]),
    ],
    notes: cancelled
      ? []
      : [
          f.text({
            bn: `জমা ও বাকি ${f.date(today)} তারিখের হিসাব অনুযায়ী।`,
            en: `Paid and due as of ${f.date(today)}.`,
          }),
        ],
    signatures: [f.text({ bn: 'খামারির সই', en: 'Farmer' }), f.text({ bn: 'ক্রেতার সই', en: 'Buyer' })],
  };
}

/** In kg, and next to it in maunds when that is how the price was agreed (LocalizationGuide §5). */
function weightOf(f: Formatter, sale: Sale): string {
  const { settlementWeightKg: kg } = sale;
  if (kg === null) return '';
  if (sale.pricingUnit !== 'PER_MAUND') return f.kg(kg);
  const maunds = toFixedString(toDecimal(kg).dividedBy(KG_PER_MAUND), 2);
  return `${f.number(maunds, 2)} ${f.text(PER.PER_MAUND)} (${f.kg(kg)})`;
}
