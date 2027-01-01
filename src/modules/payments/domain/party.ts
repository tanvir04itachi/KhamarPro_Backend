import { type PaymentDirection } from '@prisma/client';

/** Who owes the farm, or whom the farm owes. Dealers and workers come later. */
export type Party = 'BUYER' | 'SUPPLIER';

export const PARTIES: readonly Party[] = ['BUYER', 'SUPPLIER'];

/** Buyers pay the farm, the farm pays suppliers. */
export const DIRECTION_OF: Readonly<Record<Party, PaymentDirection>> = { BUYER: 'IN', SUPPLIER: 'OUT' };

/** What a debt of the party is called in requests and answers. */
export const DEBT_FIELD = { BUYER: 'saleId', SUPPLIER: 'purchaseId' } as const satisfies Record<
  Party,
  string
>;
