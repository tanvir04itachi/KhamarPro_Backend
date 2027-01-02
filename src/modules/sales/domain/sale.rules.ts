import {
  type DeductionType,
  type PricingUnit,
  type ProductType,
  type SaleChannel,
  type SpeciesGroup,
} from '@prisma/client';

import { ANIMAL_PRODUCTS, PRICED_BY, saleGross } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { sum, toDecimal, toFixedString } from '../../../shared/money';

export interface SaleData {
  readonly buyerId: string;
  readonly saleDate: string;
  readonly productType: ProductType;
  readonly isFinal: boolean;
  readonly qtyUnits: number | null;
  readonly farmWeightKg: string | null;
  readonly buyerWeightKg: string | null;
  readonly settlementWeightKg: string | null;
  readonly pricingUnit: PricingUnit;
  readonly unitPrice: string;
  readonly grossAmount: string;
  readonly deductionTotal: string;
  readonly netAmount: string;
  readonly channel: SaleChannel;
  /** Of a DEALER_BUYBACK. */
  readonly dealerLinkId: string | null;
  readonly vehicleNo: string | null;
  readonly deductions: readonly { readonly type: DeductionType; readonly amount: string }[];
}

export interface SaleInput {
  readonly buyerId: string;
  readonly saleDate: string;
  readonly productType: ProductType;
  readonly isFinal?: boolean;
  readonly qtyUnits?: number | null;
  readonly farmWeightKg?: string | null;
  readonly buyerWeightKg?: string | null;
  readonly settlementWeightKg?: string | null;
  readonly pricingUnit: PricingUnit;
  readonly unitPrice: string;
  readonly deductions?: readonly { readonly type: DeductionType; readonly amount: string }[];
  readonly channel?: SaleChannel;
  readonly dealerLinkId?: string | null;
  readonly vehicleNo?: string | null;
}

/** What the money columns hold with room to add up; more than this is a typing error. */
const MAX_AMOUNT = '9999999999.99';

const BY_PRODUCTS: readonly ProductType[] = ['FEED_BAG', 'OTHER'];
const PRODUCTS: Readonly<Record<SpeciesGroup, readonly ProductType[]>> = {
  POULTRY: ['LIVE_BIRD', 'SPENT_HEN', 'EGG', 'LITTER', ...BY_PRODUCTS],
  FISH: ['LIVE_FISH', ...BY_PRODUCTS],
};

export const isAnimal = (product: ProductType): boolean => ANIMAL_PRODUCTS.includes(product);

export const mainProduct = (group: SpeciesGroup): ProductType =>
  group === 'FISH' ? 'LIVE_FISH' : 'LIVE_BIRD';

const invalid = (field: string, issue: string, more: Record<string, unknown> = {}): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue, ...more }]);

/** A pond sells no eggs, a shed no fish. */
export function assertProductFits(product: ProductType, group: SpeciesGroup): void {
  if (!PRODUCTS[group].includes(product)) throw invalid('productType', 'otherSpecies', { group });
}

/** Works out the amounts of a sale (FR-SAL-03, -04, -12): settlement weight or pieces × price − deductions. */
export function toSaleData(input: SaleInput): SaleData {
  const { productType, pricingUnit } = input;
  const kg = (value: string | null | undefined): string | null => (value ? toFixedString(value, 3) : null);
  const qtyUnits = input.qtyUnits ?? null;
  const settlementWeightKg = kg(input.settlementWeightKg);
  const animals = isAnimal(productType);
  if (qtyUnits === null && (animals || PRICED_BY[pricingUnit] === 'COUNT')) {
    throw invalid('qtyUnits', 'required');
  }
  const gross = saleGross({ pricingUnit, unitPrice: input.unitPrice, settlementWeightKg, qtyUnits });
  if (gross === null || (animals && settlementWeightKg === null)) {
    throw invalid('settlementWeightKg', 'required');
  }
  if (input.isFinal && !animals) throw invalid('isFinal', 'onlyForAnimals');
  if (gross.greaterThan(toDecimal(MAX_AMOUNT)))
    throw invalid('unitPrice', 'totalTooHigh', { max: MAX_AMOUNT });

  const channel = input.channel ?? 'DIRECT';
  const dealerLinkId = input.dealerLinkId?.toLowerCase() ?? null;
  if (channel === 'DEALER_BUYBACK' && !dealerLinkId) throw invalid('dealerLinkId', 'required');
  if (channel !== 'DEALER_BUYBACK' && dealerLinkId) throw invalid('dealerLinkId', 'otherChannel');

  const grossAmount = toFixedString(gross, 2);
  const deductions = (input.deductions ?? []).map((d) => ({
    type: d.type,
    amount: toFixedString(d.amount, 2),
  }));
  const deductionTotal = sum(deductions.map((d) => d.amount));
  const net = toDecimal(grossAmount).minus(deductionTotal);
  if (net.isNegative()) throw invalid('deductions', 'moreThanGross');
  return {
    buyerId: input.buyerId.toLowerCase(),
    saleDate: input.saleDate,
    productType,
    isFinal: input.isFinal ?? false,
    qtyUnits,
    farmWeightKg: kg(input.farmWeightKg),
    buyerWeightKg: kg(input.buyerWeightKg),
    settlementWeightKg,
    pricingUnit,
    unitPrice: toFixedString(input.unitPrice, 2),
    grossAmount,
    deductionTotal: toFixedString(deductionTotal, 2),
    netAmount: toFixedString(net, 2),
    channel,
    dealerLinkId,
    vehicleNo: input.vehicleNo?.trim() || null,
    deductions,
  };
}
